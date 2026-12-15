import Image from "next/image";
import Link from "next/link";

import { MISSION_CRAFT_COPY } from "../lib/mission-craft-copy";
import { SHIP_TIMER_COPY } from "../lib/ship-timer-copy";
import { XP_GE_CRAFT_COPY } from "../lib/xp-ge-craft-copy";

const cards = [
  {
    href: "/mission-craft-planner",
    title: MISSION_CRAFT_COPY.title,
    question: "I want a specific artifact, stone or ship level.",
    description: MISSION_CRAFT_COPY.subtitle,
    howHref: MISSION_CRAFT_COPY.howHref,
  },
  {
    href: "/xp-ge-craft",
    title: XP_GE_CRAFT_COPY.title,
    question: "I want crafting XP for my Golden Eggs.",
    description: XP_GE_CRAFT_COPY.subtitle,
    howHref: XP_GE_CRAFT_COPY.howHref,
  },
  {
    href: "/ship-timer",
    title: SHIP_TIMER_COPY.title,
    question: "When will my ships be back?",
    description: SHIP_TIMER_COPY.subtitle,
    howHref: SHIP_TIMER_COPY.howHref,
  },
];

export default function HomePage() {
  return (
    <main className="page">
      <div className="home-brand-shell" style={{ marginBottom: 14 }}>
        <div className="home-brand-illustration" aria-hidden="true">
          <Image src="/media/hens_in_space_full.png" alt="" width={1024} height={1024} className="home-brand-illustration-image"  />
        </div>
          <div className="home-brand-copy">
            <p className="brand-kicker">techyum's Chicken-to-consumer Layer Optimization Layer (C2C-LOL)™</p>

            <h1 className="brand-title">Hens in Space</h1>
            <p className="muted home-intro">
              Planners for Egg, Inc. artifacts, crafting and ships, built from your own game.{" "}
              <Link href="/how-it-works">New here? Start with how they work.</Link>
            </p>
          </div>
      </div>

      <section className="grid cards" aria-label="Utility links">
        {cards.map((card) => (
          <article key={card.href} className="card">
            <h2 className="tool-card-title">
              <Link href={card.href} style={{ textDecoration: "none" }}>
                {card.title}
              </Link>
            </h2>
            <p className="tool-card-question">{card.question}</p>
            <p style={{ margin: 0 }} className="muted">
              {card.description}
            </p>
            <Link href={card.howHref} className="subtle-info-link">
              How it works
            </Link>
          </article>
        ))}
      </section>
    </main>
  );
}
