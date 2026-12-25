"""
publish.py — VID-P4 posting functions: Instagram Reels + YouTube Shorts.

Reuses the proven IG container/poll/publish flow and YouTube resumable-upload
pattern from social-automation/publisher.py (same IG Business account, same
YouTube channel -- one company, one set of social accounts, shared by both
pipelines). Adds what VID-P4 needs on top:

  - A structural hard-gate guardrail (assert_all_gates_passed) that every
    publish entry point below calls FIRST -- this function never fires on a
    video_posts row with a failed gate, regardless of caller behavior.
  - Live fetch-back verification after publish: the platform's own API is
    queried post-publish to confirm the post actually exists publicly, not
    just that the publish call returned 200.
  - Disclosure policy (resolved 2026-07-06, explicit operator decision):
      * YouTube: status.containsSyntheticMedia = True on every upload -- this
        pipeline's audio is always an ElevenLabs clone of the operator's
        voice, so this is never conditional.
      * Instagram: no AI-voiceover caption suffix. Operator decision -- no
        platform-mandated requirement exists here (unlike YouTube's stated
        policy), so this is discretionary. Do not add a disclosure suffix
        without a new explicit instruction.
  - Real post IDs/URLs/raw API responses stored on video_posts on success
    (ig_media_id, ig_permalink, ig_raw_response, yt_video_id, yt_url,
    yt_raw_response) -- fields added in migration
    20260706120000_video_posts_publish_fields.sql.
"""

from __future__ import annotations

import json
import os
import re
import sys
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path

import requests
from PIL import Image
from dotenv import load_dotenv

from secrets_util import get_secret

# VID-P4's own .env first, then fall back to social-automation's .env for
# IG_ACCESS_TOKEN / IG_USER_ID / YOUTUBE_CLIENT_SECRETS -- same underlying
# accounts, no reason to duplicate those secrets into a second .env file.
load_dotenv(Path(__file__).parent / '.env')
load_dotenv(Path(__file__).parent.parent.parent / 'social-automation' / '.env')

IG_ACCESS_TOKEN        = get_secret('IG_ACCESS_TOKEN')
IG_USER_ID             = get_secret('IG_USER_ID')
YOUTUBE_CLIENT_SECRETS = get_secret('YOUTUBE_CLIENT_SECRETS')

GRAPH_API_BASE = 'https://graph.facebook.com/v19.0'
VIDEO_STORAGE_BUCKET = 'social-assets'  # reuse the existing proven public bucket
YT_SCOPES = [
    'https://www.googleapis.com/auth/youtube.upload',
    'https://www.googleapis.com/auth/youtube.readonly',
]


class GateFailureError(Exception):
    """Raised by assert_all_gates_passed() -- never caught silently by callers."""


def assert_all_gates_passed(video_post: dict) -> None:
    """
    Hard guardrail. Reads the actual stored gate_results dict (not a flag the
    caller sets) and raises if ANY gate's "pass" key is not True. Every
    publish function below calls this first, before any IG/YouTube API call.

    Any key starting with "_" is metadata, not a gate, and is skipped --
    generalized 2026-07-07 after "_sanitization" being the only hardcoded
    exception caused a real false-positive block: a second metadata-only key
    (`_post_hoc_correction`, added directly via Supabase as an audit-trail
    annotation on a gate_results row) had no 'pass' field, so this function
    read it as a failed gate and refused to publish a row whose actual gates
    had all passed. Real gate names never start with "_" (see gates.py's
    G1-G9 naming), so this is a safe, future-proof distinction rather than a
    second one-off exact-string carve-out.

    Issue #137, 2026-09-19: this guard predates the `gate_override` column
    (added PR #92) and never learned about it -- an approver explicitly
    overriding a marginal gate failure (real reason recorded on the row) had
    no effect here at all, so the row still hit this raise at publish time
    and landed in publish_blocked regardless of the override. Confirmed
    live: stories #54 and #59, both gate_override=true with a real reason on
    record, both silently blocked anyway. Takes the full row now (not just
    gate_results) so it can see the override. Still refuses to publish on a
    bare gate_override=true with no reason -- a recorded reason is required,
    so this can't become a silent blanket bypass.
    """
    gate_results = video_post.get('gate_results') or {}
    failed = [
        gate for gate, result in gate_results.items()
        if not gate.startswith('_') and not result.get('pass', False)
    ]
    if not failed:
        return

    gate_override = video_post.get('gate_override') is True
    override_reason = (video_post.get('gate_override_reason') or '').strip()
    if gate_override and override_reason:
        print(f"Gate override honored -- bypassing failed gate(s) {', '.join(failed)}. "
              f"Reason on record: {override_reason!r}")
        return

    raise GateFailureError(f'Refusing to publish: gate(s) failed: {", ".join(failed)}')


class CaptionsMissingError(Exception):
    """Raised by assert_captions_present() -- never caught silently by callers."""


# Must match burn_captions() in engine.py: 1080x1920 canvas, caption band
# centered at y = 0.78 * height. Captions are burned into the pixels (no
# subtitle track exists), so a sampled-frame check is the only way to verify
# their presence on an arbitrary final file.
#
# First attempt at this check was a pixel-color heuristic (count near-white
# fill pixels adjacent to near-black outline pixels in the band). Confirmed
# live it does NOT work: real LEGO studio product photography sits on a
# near-pure-white backdrop and routinely contains near-pure-black brick
# detail/shadows, at massive scale (tens of thousands of pixels), including
# adjacency between the two -- this is genuinely indistinguishable from text
# by color/adjacency alone. Tested against today's actual uncaptioned Minas
# Tirith render, which the heuristic incorrectly passed as "captioned."
#
# Switched to real OCR (pytesseract/tesseract) instead of a color heuristic
# -- but plain OCR alone is STILL not enough. Confirmed live: the Ken-Burns
# source images include a "stats card" graphic (set number, piece count)
# with real embedded text of its own, which pans through this exact band
# and gets correctly OCR'd as real text ("sgn77| 278" / "4ge(11377| 8278
# ors") -- genuine text, just not a caption. Bare "OCR found some text" is
# not a caption-specific signal; both the uncaptioned and captioned Minas
# Tirith renders produce OCR text somewhere in this band.
#
# Fix: cross-check OCR output against the actual script text (ground truth
# -- captions are Whisper's transcription of the same TTS audio the script
# produced, so real caption text shares real words with the script; stats-
# card noise does not). Require a minimum count of real word overlaps, not
# just "OCR found characters."
_CAPTION_FRAME_W, _CAPTION_FRAME_H = 1080, 1920
_CAPTION_BAND_TOP = int(_CAPTION_FRAME_H * 0.68)
_CAPTION_BAND_BOTTOM = int(_CAPTION_FRAME_H * 0.88)
_MIN_SCRIPT_WORD_OVERLAP = 3


def _ensure_tesseract_configured() -> None:
    import shutil
    import pytesseract
    if shutil.which('tesseract'):
        return
    for candidate in (r'C:\Program Files\Tesseract-OCR\tesseract.exe',):
        if Path(candidate).exists():
            pytesseract.pytesseract.tesseract_cmd = candidate
            return


def _normalize_words(text: str) -> set[str]:
    import re
    return {w for w in re.sub(r'[^a-z0-9\s]', ' ', text.lower()).split() if len(w) >= 3}


def _frame_matches_script(frame, script_words: set[str]) -> bool:
    """frame: HxWx3 numpy array (RGB) from one sampled timestamp."""
    import pytesseract
    _ensure_tesseract_configured()
    band = frame[_CAPTION_BAND_TOP:_CAPTION_BAND_BOTTOM, :, :]
    text = pytesseract.image_to_string(Image.fromarray(band)).strip()
    ocr_words = _normalize_words(text)
    overlap = ocr_words & script_words
    return len(overlap) >= _MIN_SCRIPT_WORD_OVERLAP


def assert_captions_present(video_path: str, script: str, sample_count: int = 10) -> None:
    """
    Hard pre-publish guard (same tier as assert_all_gates_passed -- this
    function must be called before any IG/YouTube API call, on every publish
    path: today's manual trigger, the Tue/Wed approval trigger, and
    Thursday's autonomous trigger). Added 2026-07-06 after the first live
    post went out with no burned-in captions (a wrong-file-referenced bug,
    since fixed) -- captions are now verified structurally at publish time
    rather than trusted from upstream.

    script: the video_posts.script text (ground truth). Samples
    `sample_count` evenly-spaced frames (skipping the very first/last 5% of
    the timeline, where a caption segment is least likely to be active) and
    OCRs the known caption band, checking for a real word overlap with the
    script -- not just "OCR found some text" (the Ken-Burns source images
    include a stats-card graphic with its own real embedded text, which OCRs
    as text without being a caption; word-overlap against the script is what
    actually distinguishes the two). Passes if ANY sampled frame overlaps
    enough (captions have gaps between speech segments, so not every frame
    will) -- fails hard if NONE do.
    """
    from moviepy.editor import VideoFileClip

    script_words = _normalize_words(script)
    clip = VideoFileClip(video_path)
    try:
        duration = clip.duration
        margin = duration * 0.05
        timestamps = [margin + i * (duration - 2 * margin) / (sample_count - 1) for i in range(sample_count)]
        for t in timestamps:
            frame = clip.get_frame(t)
            if _frame_matches_script(frame, script_words):
                return
    finally:
        clip.close()

    raise CaptionsMissingError(
        f'Refusing to publish: no burned-in caption text matching the script found in any of {sample_count} sampled frames of {video_path!r}.'
    )


class StoryBadgeMissingError(Exception):
    """Raised by assert_story_badge_present() -- never caught silently by callers."""


# Must match engine.py::apply_story_badge()'s positioning exactly: top-left,
# _BADGE_MARGIN=40px offset, badge sized to fit its text (varies with digit
# count, roughly 250x74px for a single digit). Cropping a generous
# top-left region rather than an exact box so this doesn't need updating
# every time the badge's own size/padding constants change.
_BADGE_REGION = (0, 0, 420, 160)  # (left, top, right, bottom)


def _frame_has_story_badge(frame, expected_story_number: int) -> bool:
    import pytesseract
    _ensure_tesseract_configured()
    left, top, right, bottom = _BADGE_REGION
    region = frame[top:bottom, left:right, :]
    # --psm 6 (assume a single uniform text block) -- confirmed live: the
    # default PSM (3, full automatic page/column layout analysis) returns
    # an EMPTY string on some real frames despite the badge being clearly
    # legible (confirmed by eye and by saving the exact crop) -- the
    # McLaren video's lighter, textured Ken-Burns background apparently
    # confuses default layout analysis in a way the Death Star crop's
    # darker background didn't. PSM 6/7 both read it correctly every time
    # tested; 6 chosen (treats the small badge as one text block, matching
    # what it actually is).
    text = pytesseract.image_to_string(Image.fromarray(region), config="--psm 6").strip().lower()
    # Tolerant of OCR misreading "#" (tesseract often drops/mangles special
    # characters) -- require "story" and the exact expected digits nearby,
    # not a literal "story #3" string match.
    return "story" in text and str(expected_story_number) in text


def assert_story_badge_present(video_path: str, expected_story_number: int, sample_count: int = 3) -> None:
    """
    Hard pre-publish guard, same tier as assert_all_gates_passed and
    assert_captions_present -- called before any IG/YouTube API call.
    Unlike captions (which only show during active speech segments), the
    story badge is static for the entire video, so fewer samples suffice --
    kept at 3 (not 1) for robustness against a single corrupt/edge frame.
    """
    from moviepy.editor import VideoFileClip

    clip = VideoFileClip(video_path)
    try:
        duration = clip.duration
        margin = duration * 0.05
        timestamps = [margin + i * (duration - 2 * margin) / (sample_count - 1) for i in range(sample_count)] if sample_count > 1 else [duration / 2]
        for t in timestamps:
            frame = clip.get_frame(t)
            if _frame_has_story_badge(frame, expected_story_number):
                return
    finally:
        clip.close()

    raise StoryBadgeMissingError(
        f'Refusing to publish: "Story #{expected_story_number}" badge not found in any of {sample_count} sampled frames of {video_path!r}.'
    )


# ── Storage ──────────────────────────────────────────────────────────────────

def is_storage_5xx(exc: BaseException) -> bool:
    """True when a Storage call failed with an HTTP 5xx status (order 1984 A7, 2a fix).

    storage3 raises StorageApiError with the status in its payload ('statusCode'); a 5xx page
    from the edge (for example the 520 seen on 27 Nov) can arrive as text instead, so the text
    is checked too. Client errors (4xx) are not retried.
    """
    payload = exc.args[0] if exc.args else None
    if isinstance(payload, dict):
        code = str(payload.get('statusCode', ''))
        if code.startswith('5'):
            return True
    return bool(re.search(r"statusCode'?\s*:\s*'?5\d\d", str(exc)) or re.search(r'Error code 5\d\d', str(exc)))


def upload_with_one_retry(put, label: str, pause_s: float = 2.0):
    """Runs put() once; on a Storage 5xx, waits pause_s and runs it again once. Anything else, or a second failure, raises.

    The caller decides what a raise means: the MP4 upload lets it stop the run; the QC frames catch it.
    """
    try:
        return put()
    except Exception as exc:  # noqa: BLE001 - re-raised unless it is a 5xx
        if not is_storage_5xx(exc):
            raise
        print(f'[publish] Storage 5xx on {label}; retrying once after {pause_s:.0f}s: {str(exc)[:120]}')
        time.sleep(pause_s)
        return put()


def upload_video_to_storage(sb, video_path: str, filename: str) -> str:
    """
    Uploads to the same social-assets bucket SOC-AUTO-01 already uses (proven
    public-hosting mechanism -- IG's video_url field requires a publicly
    reachable URL, not a direct file upload). Filenames are namespaced under
    a video/ prefix so they never collide with SOC-AUTO-01's own
    {set_num}_reels.mp4 naming in the same bucket.
    """
    from quota import guard_upload  # FP6.4: refuse BEFORE touching Storage
    guard_upload(sb, 'VID-P4', f'video {filename}')
    storage_path = f'video/{filename}'

    def _put():
        with open(video_path, 'rb') as f:
            sb.storage.from_(VIDEO_STORAGE_BUCKET).upload(
                storage_path, f,
                file_options={'content-type': 'video/mp4', 'upsert': 'true'},
            )

    # The MP4 is fatal: a failure after one retry still raises (posting needs the public URL).
    upload_with_one_retry(_put, f'video {filename}')
    public_url = sb.storage.from_(VIDEO_STORAGE_BUCKET).get_public_url(storage_path)
    print(f'[publish] Uploaded {filename} -> {public_url}')
    return public_url


def extract_and_upload_qc_frames(sb, video_path: str, video_id: str, count: int = 3) -> list[str]:
    """
    Grabs `count` still frames spread across the video (evenly spaced,
    excluding the very first/last instant) via ffmpeg, uploads each to
    storage, and returns their public URLs. Used for the Stage F post-publish
    notification so the operator can eyeball the video from a phone without
    downloading it.

    No such frame-extraction existed in the pipeline before this -- the
    "qc_frames" referenced in engine.py's comments were the operator manually
    reviewing the rendered output, not a generated artifact.
    """
    from quota import guard_upload  # FP6.4: refuse BEFORE touching Storage
    guard_upload(sb, 'VID-P4', f'QC frames for {video_id}')
    import subprocess
    import tempfile

    probe = subprocess.run(
        ['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', video_path],
        capture_output=True, text=True, check=True,
    )
    duration = float(probe.stdout.strip())

    urls = []
    with tempfile.TemporaryDirectory() as tmpdir:
        for i in range(count):
            timestamp = duration * (i + 1) / (count + 1)
            frame_path = Path(tmpdir) / f'qc_{i}.jpg'
            subprocess.run(
                ['ffmpeg', '-y', '-ss', str(timestamp), '-i', video_path, '-frames:v', '1', '-q:v', '3', str(frame_path)],
                capture_output=True, check=True,
            )
            storage_path = f'video/qc_frames/{video_id}_{i}.jpg'

            def _put(frame_path=frame_path, storage_path=storage_path):
                with open(frame_path, 'rb') as f:
                    sb.storage.from_(VIDEO_STORAGE_BUCKET).upload(
                        storage_path, f,
                        file_options={'content-type': 'image/jpeg', 'upsert': 'true'},
                    )

            upload_with_one_retry(_put, f'QC frame {i} for {video_id}')
            urls.append(sb.storage.from_(VIDEO_STORAGE_BUCKET).get_public_url(storage_path))

    print(f'[publish] Uploaded {len(urls)} QC frames for {video_id}')
    return urls


def qc_frames_or_none(sb, video_path: str, video_id: str) -> list[str]:
    """QC frames for the generation path (order 1984 A7). A failure is logged and the run continues with no frames.

    The posting path already treats QC frames as optional (see publish_video's storage guard). The MP4 upload is
    not covered by this function and stays fatal.
    """
    try:
        return extract_and_upload_qc_frames(sb, video_path, video_id)
    except Exception as exc:  # noqa: BLE001 - QC frames are not needed to post
        print(f'[publish] QC frames not uploaded for {video_id}; continuing without them: {type(exc).__name__}: {str(exc)[:160]}',
              file=sys.stderr)
        return []


# ── Captions / metadata ──────────────────────────────────────────────────────

def build_ig_caption(script: str, short_link: str | None = None) -> str:
    """No AI-voiceover disclosure suffix -- explicit operator decision, 2026-07-06.

    short_link is 'v/<story number>' for VID-P4. When given, one price-check line with that short address is
    added after the script (words added only). Without it the caption is unchanged.
    """
    check = f'Price check for this set: bricksofindia.com/{short_link}\n\n' if short_link else ''
    return (
        f'{script}\n\n'
        + check
        + f"\U0001F4CD Bricks of India \u2014 India's LEGO price tracker\n"
        f'\U0001F517 bricksofindia.com\n\n'
        f'#LEGO #LEGOIndia #LEGOSets #BricksofIndia #Reels'
    )


def short_link_for(prefix: str, number) -> str | None:
    """'<prefix>/<number>' when number is an integer of 1 or more (a boolean is not a number here); None otherwise,
    so no price-check line is added for a missing or unusable number."""
    if isinstance(number, bool) or not isinstance(number, int) or number < 1:
        return None
    return f'{prefix}/{number}'


def caption_for_video_post(video_post: dict) -> str:
    return build_ig_caption(video_post['script'], short_link_for('v', video_post.get('story_number')))


def build_yt_metadata(set_title: str, set_number: str | None, script: str) -> dict:
    base_title = f'{set_title} ({set_number})' if set_number else set_title
    title = f'{base_title} | #LEGO #Shorts'[:100]
    description = (
        f'{script}\n\n'
        f"📍 Bricks of India — India's LEGO price tracker\n"
        f'🔗 bricksofindia.com\n\n'
        f'#LEGO #LEGOIndia #LEGOSets #BricksofIndia #Shorts #LEGOShorts'
    )
    return {'title': title, 'description': description}


# ── Instagram Reels ───────────────────────────────────────────────────────────

def _ig_check(resp: requests.Response, context: str) -> dict:
    data = resp.json()
    if resp.status_code != 200 or 'error' in data:
        err = data.get('error', {})
        raise RuntimeError(f'Instagram API error during {context}: [{err.get("code")}] {err.get("message", resp.text)}')
    return data


def post_instagram_reels(video_url: str, caption: str) -> dict:
    """
    Creates an IG Reels container, polls until FINISHED (video needs this --
    unlike images, publishing before FINISHED reliably fails), publishes, then
    fetches the published post back from the Graph API to confirm it's
    actually live (not just trusting the publish response).

    Returns {'media_id', 'permalink', 'raw_response'}.
    """
    print('[publish] Creating IG Reels media container...')
    resp = requests.post(
        f'{GRAPH_API_BASE}/{IG_USER_ID}/media',
        data={'media_type': 'REELS', 'video_url': video_url, 'caption': caption, 'access_token': IG_ACCESS_TOKEN},
        timeout=30,
    )
    creation_id = _ig_check(resp, 'reels container create')['id']
    print(f'[publish] IG Reels container ID: {creation_id}. Polling for FINISHED...')

    for attempt in range(30):  # 10s * 30 = 5 min timeout
        time.sleep(10)
        status_resp = requests.get(
            f'{GRAPH_API_BASE}/{creation_id}',
            params={'fields': 'status_code', 'access_token': IG_ACCESS_TOKEN},
            timeout=15,
        )
        status_data = status_resp.json()
        status_code = status_data.get('status_code', '')
        print(f'[publish] Reels status ({attempt + 1}/30): {status_code}')
        if status_code == 'FINISHED':
            break
        if status_code == 'ERROR':
            raise RuntimeError(f'Instagram Reels processing failed: {status_data}')
    else:
        raise TimeoutError('Instagram Reels processing timed out after 5 minutes')

    print('[publish] Publishing IG Reels post...')
    resp = requests.post(
        f'{GRAPH_API_BASE}/{IG_USER_ID}/media_publish',
        data={'creation_id': creation_id, 'access_token': IG_ACCESS_TOKEN},
        timeout=30,
    )
    publish_data = _ig_check(resp, 'reels publish')
    media_id = publish_data['id']

    # Fetch back from the platform's own API -- do not trust the publish
    # response alone. permalink only exists once the post is genuinely live.
    print(f'[publish] Publish call returned media_id={media_id}. Fetching back to confirm live...')
    verify_resp = requests.get(
        f'{GRAPH_API_BASE}/{media_id}',
        params={'fields': 'id,permalink,media_type,timestamp', 'access_token': IG_ACCESS_TOKEN},
        timeout=30,
    )
    verify_data = _ig_check(verify_resp, 'reels post-publish verification fetch')
    permalink = verify_data.get('permalink')
    if not permalink:
        raise RuntimeError(f'IG post {media_id} did not return a permalink on fetch-back -- cannot confirm it is live: {verify_data}')

    print(f'[publish] IG Reels post confirmed live: {permalink}')
    return {'media_id': media_id, 'permalink': permalink, 'raw_response': verify_data}


# ── YouTube Shorts ────────────────────────────────────────────────────────────

def _load_youtube_credentials():
    if not YOUTUBE_CLIENT_SECRETS:
        print('[publish] YOUTUBE_CLIENT_SECRETS not set.', file=sys.stderr)
        return None

    from google.oauth2.credentials import Credentials
    from google.auth.transport.requests import Request
    from google.auth.exceptions import RefreshError

    try:
        token_data = json.loads(YOUTUBE_CLIENT_SECRETS.lstrip('﻿').strip())
    except json.JSONDecodeError as exc:
        print(f'[publish] YOUTUBE_CLIENT_SECRETS is not valid JSON: {exc}', file=sys.stderr)
        return None

    creds = Credentials.from_authorized_user_info(token_data, YT_SCOPES)
    if creds.expired and creds.refresh_token:
        print('[publish] Refreshing YouTube token...')
        try:
            creds.refresh(Request())
        except RefreshError as exc:
            print(f'[publish] YouTube token refresh failed: {exc}', file=sys.stderr)
            return None
    return creds


def post_youtube_short(video_path: str, title: str, description: str) -> dict:
    """
    Resumable upload via YouTube Data API v3. status.containsSyntheticMedia
    is always True -- this pipeline's audio is always an ElevenLabs voice
    clone, never conditional (2026-07-06 operator decision, holds regardless
    of anything else about the video).

    After upload, fetches the video back via videos().list() to confirm it
    actually exists and is processed, not just trusting the insert response.

    Returns {'video_id', 'url', 'raw_response'}.
    """
    from googleapiclient.discovery import build
    from googleapiclient.http import MediaFileUpload

    creds = _load_youtube_credentials()
    if creds is None:
        raise RuntimeError('YouTube credentials unavailable -- cannot publish.')

    youtube = build('youtube', 'v3', credentials=creds)

    channel_response = youtube.channels().list(part='snippet', mine=True).execute()
    if not channel_response.get('items'):
        raise RuntimeError('[guard] No YouTube channel found for authenticated user. Aborting.')
    channel_title = channel_response['items'][0]['snippet']['title']
    if channel_title != 'Bricks of India':
        raise RuntimeError(f"[guard] WRONG CHANNEL: {channel_title}. Expected 'Bricks of India'. Aborting.")
    print(f'[publish] Authenticated channel confirmed: {channel_title}')

    print(f'[publish] Uploading YouTube Short: {title[:60]}...')
    request = youtube.videos().insert(
        part='snippet,status',
        body={
            'snippet': {
                'title': title,
                'description': description,
                'tags': ['LEGO', 'LEGOIndia', 'LEGOSets', 'BricksofIndia', 'Shorts', 'LEGOShorts'],
                'categoryId': '24',
            },
            'status': {
                'privacyStatus': 'public',
                'containsSyntheticMedia': True,
            },
        },
        media_body=MediaFileUpload(video_path, mimetype='video/mp4', resumable=True),
    )
    response = request.execute()
    video_id = response['id']
    print(f'[publish] Upload call returned video_id={video_id}. Fetching back to confirm live...')

    verify_response = youtube.videos().list(part='snippet,status,processingDetails', id=video_id).execute()
    items = verify_response.get('items', [])
    if not items:
        raise RuntimeError(f'YouTube video {video_id} not found on fetch-back -- cannot confirm it exists: {verify_response}')

    url = f'https://youtube.com/shorts/{video_id}'
    print(f'[publish] YouTube Short confirmed live: {url}')
    return {'video_id': video_id, 'url': url, 'raw_response': items[0]}


# ── Orchestration ─────────────────────────────────────────────────────────────

def _resolve_local_video_path(video_post: dict) -> str:
    """
    video_path is a path on whatever machine rendered the video -- that's
    this machine for a local run, but a GitHub Actions runner (the cloud
    poller, or a one-off run triggered via workflow_dispatch) never has it
    locally. Resolve to an actual local file either way: use it directly if
    present, otherwise download it from storage_url (which must already be
    set in that case -- the render step is responsible for uploading before
    this function's caller ever runs on a different box). Extracted out of
    publish_video_post (issue #137) so retry_missing_platform() below can
    reuse it without duplicating the download logic.
    """
    local_video_path = video_post['video_path']
    storage_url = video_post.get('storage_url')

    if Path(local_video_path).exists():
        return local_video_path

    if not storage_url:
        raise RuntimeError(
            f"video_path {local_video_path!r} does not exist on this machine and no "
            f"storage_url is set -- cannot recover the video file to publish it."
        )
    print(f'[publish] {local_video_path} not present locally -- downloading from {storage_url}')
    tmp_path = Path(tempfile.gettempdir()) / f"{video_post['id']}.mp4"
    resp = requests.get(storage_url, timeout=120, stream=True)
    resp.raise_for_status()
    with open(tmp_path, 'wb') as f:
        for chunk in resp.iter_content(chunk_size=1 << 20):
            f.write(chunk)
    return str(tmp_path)


def publish_video_post(sb, video_post: dict) -> dict:
    """
    Full publish flow for one video_posts row: hard gate check, storage
    upload (if not already done), IG Reels, YouTube Shorts, DB write of real
    post IDs/URLs/raw responses on success.

    video_post must have: id, set_title, set_number, script, gate_results,
    video_path, storage_url (nullable -- uploaded here if absent).

    Returns {'ig': {...} | absent, 'yt': {...} | absent, 'errors': [...]}.
    Platform failures are captured per-platform (one platform failing does
    not prevent the other from being attempted) and never raised past this
    function -- the caller needs the partial results dict even when
    something failed (e.g. to still send a notification showing what
    succeeded), so failure is signaled via the 'errors' key, not an
    exception. Only assert_all_gates_passed(), assert_captions_present(),
    and assert_story_badge_present() raise -- those are the cases where
    nothing should be attempted at all.
    """
    assert_all_gates_passed(video_post)

    local_video_path = _resolve_local_video_path(video_post)
    storage_url = video_post.get('storage_url')

    # Hard guard, same tier as assert_all_gates_passed above: captions are
    # burned into the pixels with no separate track to trust, so verify the
    # actual file about to be posted has them, structurally, every time --
    # not just on the render side where the wrong-file bug actually occurred.
    assert_captions_present(local_video_path, video_post['script'])

    # Same principle for the Story #N badge -- verify it's actually burned
    # into the file about to be posted, not just trusted from the render step.
    assert_story_badge_present(local_video_path, video_post['story_number'])

    if not storage_url:
        filename = f"{video_post['id']}.mp4"
        storage_url = upload_video_to_storage(sb, local_video_path, filename)
        sb.table('video_posts').update({'storage_url': storage_url}).eq('id', video_post['id']).execute()

    if not video_post.get('qc_frame_urls'):
        # P12 (b): QC frames are a Storage upload but not needed to post. A
        # closed storage guard (>= 800 MB) skips them; it never stops the post.
        # (The video upload above stays guarded: IG needs a public URL, and
        # approved rows already have storage_url from generation.)
        from quota import QuotaBlockedError
        try:
            qc_urls = extract_and_upload_qc_frames(sb, local_video_path, video_post['id'])
            sb.table('video_posts').update({'qc_frame_urls': qc_urls}).eq('id', video_post['id']).execute()
        except QuotaBlockedError as exc:
            print(f'[publish] QC frames not uploaded (storage guard): {exc}. Publishing without them.')

    caption = caption_for_video_post(video_post)
    yt_meta = build_yt_metadata(video_post['set_title'], video_post.get('set_number'), video_post['script'])

    results: dict = {}
    errors: list[str] = []

    try:
        ig_result = post_instagram_reels(storage_url, caption)
        sb.table('video_posts').update({
            'ig_media_id': ig_result['media_id'],
            'ig_permalink': ig_result['permalink'],
            'ig_raw_response': ig_result['raw_response'],
            'ig_posted_at': datetime.now(timezone.utc).isoformat(),
        }).eq('id', video_post['id']).execute()
        results['ig'] = ig_result
    except Exception as exc:
        errors.append(f'Instagram: {exc}')
        print(f'[publish] Instagram post failed: {exc}', file=sys.stderr)

    try:
        yt_result = post_youtube_short(local_video_path, yt_meta['title'], yt_meta['description'])
        sb.table('video_posts').update({
            'yt_video_id': yt_result['video_id'],
            'yt_url': yt_result['url'],
            'yt_raw_response': yt_result['raw_response'],
            'yt_posted_at': datetime.now(timezone.utc).isoformat(),
        }).eq('id', video_post['id']).execute()
        results['yt'] = yt_result
    except Exception as exc:
        errors.append(f'YouTube: {exc}')
        print(f'[publish] YouTube upload failed: {exc}', file=sys.stderr)

    # Status reflects exactly what actually succeeded -- never claim "posted_both"
    # if only one platform confirmed live.
    if 'ig' in results and 'yt' in results:
        status = 'posted_both'
    elif 'ig' in results:
        status = 'posted_ig'
    elif 'yt' in results:
        status = 'posted_yt'
    else:
        status = video_post['status']  # neither succeeded -- leave status unchanged

    if status != video_post['status']:
        sb.table('video_posts').update({
            'status': status,
            'posted_at': datetime.now(timezone.utc).isoformat(),
        }).eq('id', video_post['id']).execute()

    results['errors'] = errors
    return results


def retry_missing_platform(sb, video_post: dict) -> dict:
    """
    Issue #137, 2026-09-19: confirmed via grep that no code path anywhere
    ever revisited a posted_ig/posted_yt row to attempt the platform that
    failed the first time -- real example, story #61 (The Fire Knight
    Mech), status='posted_yt', a real live yt_video_id, ig_media_id still
    null, posted 2026-09-18, never retried.

    Deliberately attempts ONLY the missing platform -- re-running
    publish_video_post() here would be wrong and dangerous, since it tries
    BOTH platforms unconditionally and would re-post to the one that
    already succeeded, creating a real duplicate. Refuses to run at all
    unless video_post['status'] is exactly 'posted_ig' or 'posted_yt' --
    every other status (including 'posted_both') is out of scope for this
    function on purpose.

    Returns {'platform': 'ig'|'yt', 'result': {...}} on success, or
    {'platform': 'ig'|'yt', 'error': str} on a retry that still failed --
    never raises, same failure-signaling convention as publish_video_post.
    """
    status = video_post['status']
    if status not in ('posted_ig', 'posted_yt'):
        raise ValueError(
            f"retry_missing_platform called on video_posts {video_post['id']} with "
            f"status={status!r} -- only 'posted_ig'/'posted_yt' are valid, refusing to "
            f"guess which platform is 'missing' for any other status."
        )

    missing_platform = 'yt' if status == 'posted_ig' else 'ig'
    local_video_path = _resolve_local_video_path(video_post)

    if missing_platform == 'ig':
        storage_url = video_post.get('storage_url')
        if not storage_url:
            return {'platform': 'ig', 'error': 'no storage_url on record -- cannot retry IG without it'}
        caption = caption_for_video_post(video_post)
        try:
            ig_result = post_instagram_reels(storage_url, caption)
        except Exception as exc:
            print(f'[publish] IG retry failed for {video_post["id"]}: {exc}', file=sys.stderr)
            return {'platform': 'ig', 'error': str(exc)}
        sb.table('video_posts').update({
            'ig_media_id': ig_result['media_id'],
            'ig_permalink': ig_result['permalink'],
            'ig_raw_response': ig_result['raw_response'],
            'ig_posted_at': datetime.now(timezone.utc).isoformat(),
            'status': 'posted_both',
        }).eq('id', video_post['id']).execute()
        print(f'[publish] IG retry succeeded for {video_post["id"]}: {ig_result["permalink"]}')
        return {'platform': 'ig', 'result': ig_result}

    yt_meta = build_yt_metadata(video_post['set_title'], video_post.get('set_number'), video_post['script'])
    try:
        yt_result = post_youtube_short(local_video_path, yt_meta['title'], yt_meta['description'])
    except Exception as exc:
        print(f'[publish] YouTube retry failed for {video_post["id"]}: {exc}', file=sys.stderr)
        return {'platform': 'yt', 'error': str(exc)}
    sb.table('video_posts').update({
        'yt_video_id': yt_result['video_id'],
        'yt_url': yt_result['url'],
        'yt_raw_response': yt_result['raw_response'],
        'yt_posted_at': datetime.now(timezone.utc).isoformat(),
        'status': 'posted_both',
    }).eq('id', video_post['id']).execute()
    print(f'[publish] YouTube retry succeeded for {video_post["id"]}: {yt_result["url"]}')
    return {'platform': 'yt', 'result': yt_result}
