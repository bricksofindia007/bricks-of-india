import type { BrickStory } from '@/lib/brick-stories';

const body = String.raw`*In 1949, LEGO bricks had the structural confidence of a house of cards during a Mumbai ceiling-fan test. Stack them up, bump the table, and watch the entire masterpiece collapse like a badly defended Test innings. Then, at precisely 1:58 pm on January 28, 1958, a filing in Copenhagen changed plastic engineering forever — let's gooooo!*

*Welcome to Bricks of India, where every brick tells a story. And today's story is NOT going to cost you any money. It did cost LEGO a few good bricks and some glue, though.*

Hello Brickfans, I'm Abhinav, and this is **Brick Stories** — where we dig into the verified engineering and history behind the bricks that currently own most of your display shelf (and half of your wallet).

Last time, in [Story 01](/brick-stories/ole-kirk-kristiansen-lego-origins-1932-1949), we traced Ole Kirk Kristiansen from carpentry loans to **Automatic Binding Bricks** in 1949. Today we cover the five days that turned those loose plastic boxes into an empire.

## Verified Quick Facts: The 1958 Patent

| Field | Verified fact | Source |
| --- | --- | --- |
| **Danish filing** | **January 28, 1958, at 1:58 pm** (Patent No. 92683) | LEGO® History; DOAIPM |
| **US patent** | **US 3,005,282**, "Toy building brick" | Google Patents |
| **Inventor** | **Godtfred Kirk Christiansen** (Billund, Denmark) | Google Patents |
| **Assignee** | **Interlego A.G.** (Zug, Switzerland) | Google Patents |
| **US filing and grant** | Filed **July 28, 1958**; granted **October 24, 1961** | Google Patents |
| **US expiry** | **October 24, 1978** | Google Patents |
| **Six 2×4 bricks of one colour** | **915,103,765** combinations (LEGO's 1974 figure was **102,981,500**, which counted only towers six bricks high) | University of Copenhagen |

## The Problem With 1949: Hollow Shells Don't Hold

The early **Automatic Binding Bricks** launched in 1949 were essentially hollow rectangular shells. They stacked, yes — right up until a child actually tried to move the model. With nothing inside the underside to grip the studs below, models wobbled, and the complaints came in.

To solve it, Ole Kirk's son **Godtfred Kirk Christiansen** had to crack a sneaky physics paradox: make the bricks lock together tightly enough to survive real play, yet pull apart easily enough for small hands.

*Basically, the opposite of a jar of pickle tightly shut by your grandmother.*

## Five Days, Two Tubes, Then Three

On **January 23, 1958**, Godtfred sat down in Billund with **Axel Thomsen**, who ran LEGO's German sales office and had come with bad news: customers in Germany found the bricks wobbly. Godtfred sketched a brick with tubes inside it. The first sample he ordered had **two**.

The next day he took his sketches to a patent agency in Copenhagen. Somewhere on the way home, he changed his mind. **Three** tubes would hold better. So the head of the moulding shop, **Ove Nielsen**, made a new sample by cutting up existing bricks and gluing the bits together, and it went off to Copenhagen by express courier.

*One of the most important objects in toy history was, briefly, a craft project held together with glue. Every school-project parent in India may now feel seen.*

## January 28, 1958 at 1:58 pm: Three Hollow Tubes

The solution was deceptively simple: place **hollow cylindrical tubes** inside the underside of the brick, positioned precisely between the studs of the brick beneath. A 2×4 brick gets three. When pressed together, the studs wedge between the tubes and the outer wall, so each stud is held at three points. That is **clutch power**.

According to the official LEGO® History archive, the Danish patent application was submitted on **January 28, 1958 at 1:58 pm**. Six months later, on **July 28, 1958**, the US application followed. It was granted on **October 24, 1961** as **US 3,005,282**, "Toy building brick".

And because the design has barely changed since, LEGO says two bricks made 60 years apart can still fit together — a level of backwards compatibility that puts the smartphone-charger industry to shame.

## The Math: 102 Million Was Actually a Massive Undercount

For decades, LEGO cited a 1974 figure claiming six **2×4** bricks of the same colour could be combined in **102,981,500** ways. That number only counted towers six bricks high.

In 2004, mathematician **Søren Eilers** at the University of Copenhagen published the results of a computer program that counted *every* way to join them — sideways, offset, and overhanging included. The total for just **six identical 2×4 bricks** jumped to **915,103,765** combinations. (A Danish student, Mikkel Abrahamsen, reached the same total with his own program.)

*Which is a comforting reminder: if you're spending ₹10,000+ on a flagship set, technically you're buying a modest fraction of infinity. My wallet finds this argument deeply suspicious.*

## 1978: What Happened When the Patent Expired

Nothing lasts forever — not even genius plastic cylinders. The US patent ran out on **October 24, 1978**, and rival brick makers had their opening.

LEGO then tried another door: registering the shape of the brick itself as a trademark in Europe. In **2010**, the EU's top court said no. The studs do a technical job, it ruled, and trademark law can't be used to keep a technical solution to yourself forever. That is why compatible bricks can sit on shop shelves today, as long as nobody pretends they are **LEGO®**. The name and logo are still very much protected.
`;

export const story02: BrickStory = {
  number: 2,
  slug: '1958-stud-and-tube-patent-lego-interlocking-bricks',
  title: 'The 1958 Stud-and-Tube Patent: How Three Hollow Cylinders Solved Interlocking Bricks Forever',
  series: 'Iconic Pieces',
  description: 'How Godtfred Kirk Christiansen fixed the wobbly LEGO brick in five days, patented it on 28 January 1958, and why six bricks make 915,103,765 combinations.',
  publishedOn: '2026-12-25',
  hero: {
    src: '/images/brick-stories/story-02/hero.webp',
    alt: 'Illustration of a 1950s Danish drawing board with a sketch of a brick underside and two red bricks, one upside down showing its three tubes',
    width: 1024,
    height: 576,
  },
  timeline: {
    src: '/images/brick-stories/story-02/diagram.webp',
    alt: 'Diagram of a 2×4 brick seen from below: hollow in 1949, and with three tubes holding each stud at three points in 1958',
    width: 1080,
    height: 1920,
    beforeHeading: 'The Math: 102 Million Was Actually a Massive Undercount',
  },
  videoUrl: null,
  body,
  faq: [
    { question: 'When was the modern LEGO brick patented?', answer: 'The Danish patent application (Patent No. 92683) was filed on **January 28, 1958, at 1:58 pm**. The US patent (US 3,005,282) was filed on **July 28, 1958**, and granted on **October 24, 1961**.' },
    { question: 'Who invented the stud-and-tube coupling system?', answer: '**Godtfred Kirk Christiansen**, son of LEGO founder Ole Kirk Kristiansen, is the listed inventor on US 3,005,282, which is assigned to Interlego A.G.' },
    { question: 'How many ways can six 2×4 LEGO bricks be combined?', answer: '**915,103,765 ways** for six bricks of the same colour, calculated by mathematician Søren Eilers at the University of Copenhagen. LEGO\'s older 1974 figure of **102,981,500** counted only towers six bricks high.' },
    { question: 'Do 1958 LEGO bricks fit modern sets?', answer: 'Yes. LEGO says the 1958 design has not changed significantly, and that two bricks made 60 years apart can still fit together.' },
    { question: 'Want today\'s actual LEGO prices in India?', answer: 'This Brick Story covers verified engineering history. For live Indian set pricing and discounts, check [bricksofindia.com](https://bricksofindia.com).' },
  ],
  sources: [
    { title: 'LEGO History: The stud and tube principle', url: 'https://www.lego.com/en-us/history/articles/d-the-stud-and-tube-principle' },
    { title: 'LEGO Ambassador Network: the five days behind the brick', url: 'https://lan.lego.com/news/overview/surprising-discovery-about-godtfred-kirk-christiansen-revealed-on-his-100th-birthday-r265' },
    { title: 'Google Patents: US 3,005,282, Toy building brick', url: 'https://patents.google.com/patent/US3005282A/en' },
    { title: 'DOAIPM: The LEGO brick (Danish Patent No. 92683)', url: 'https://doaipm.com/en/blog/product-rank-18-lego-brick/' },
    { title: 'LEGO Group: 60 years of LEGO bricks', url: 'https://www.prnewswire.com/news-releases/the-lego-group-celebrates-60-years-of-lego-bricks-and-endless-creativity-300588662.html' },
    { title: 'University of Copenhagen: A LEGO counting problem', url: 'https://web.math.ku.dk/~eilers/lego.html' },
    { title: 'Durhuus and Eilers: On the entropy of LEGO', url: 'https://arxiv.org/abs/math/0504039' },
    { title: 'William Fry: LEGO loses trade mark case over its red brick', url: 'https://www.williamfry.com/?p=134071' },
  ],
};
