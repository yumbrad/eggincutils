import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";

import styles from "./page.module.css";

export const metadata: Metadata = {
  title: "How it works · Hens in Space",
  description: "What each Hens in Space planner is for, how to read its plan, and the Egg, Inc. reasons behind it.",
};

const SECTIONS = [
  { href: "#which", label: "Which tool" },
  { href: "#game", label: "The game in brief" },
  { href: "#aap", label: "Artifact Attainment" },
  { href: "#xp", label: "Craft XP" },
  { href: "#ship-returns", label: "Ship Returns" },
  { href: "#words", label: "Words" },
];

const WORDS: Array<[string, string]> = [
  ["EID", "Your Egg, Inc. ID. The tools read your game backup with it; leave it blank for a demo."],
  ["GE · SE", "Golden Eggs (crafting and research currency) · Soul Eggs."],
  ["T1–T4", "An artifact's tier. T4 is the top."],
  ["Shiny · R / E / L", 'A rare, epic or legendary copy. "Rare+" means rare or better.'],
  ["S / M / L", "Short, Standard and Extended missions on the site's ship chips."],
  ["Exhen · Exliner", "An extended Henerprise · an extended Henliner (Atreggies Henliner)."],
  ["Slot", "One of your 3 mission slots."],
  ["In the air", "Launched and not back yet. Its expected drops already count."],
  ["Prep launch", "A launch that unlocks or levels a ship before the plan farms with it."],
  ["Dubcap", "A double-capacity event: launches made during it bring twice the drops."],
  ["Ultra", "The game's subscription. Some dubcaps are for Ultra players only."],
  ["FTL · Zero-G", "Epic research: mission time (−1% a level, to −60%) · ship capacity (+5% a level, to +50%)."],
  ["Demote · Consume", "Turn a shiny back into a common · destroy an artifact for stones, fragments or GE."],
  ["Slotted stones", "Stones set into your artifacts. Using one in a craft means taking it out first."],
  ["PoV · Humility", "Path of Virtue, the second farm · the egg its ships launch from."],
  ["Shift", "Switching your Path of Virtue farm to another egg. Each one costs Soul Eggs, more every time."],
  ["AAP", "This site's Artifact Attainment Planner."],
];

export default function HowItWorksPage() {
  return (
    <main className="page">
      <div className="panel brand-panel">
        <div className="brand-header" data-compact="1">
          <Link href="/" className="brand-mark-shell brand-mark-link" aria-label="Back to menu">
            <Image
              src="/media/hamster_egg_poly.png"
              alt=""
              width={1024}
              height={1536}
              className="brand-mark"
              priority
            />
          </Link>
          <div className="brand-copy">
            <h1 className="brand-title">How it works</h1>
            <p className="muted brand-subtitle">
              What each planner is for, how to read its plan, and the game reasons behind it.
            </p>
          </div>
        </div>
        <nav className={styles.toc} aria-label="Sections">
          {SECTIONS.map((section) => (
            <a key={section.href} href={section.href}>
              {section.label}
            </a>
          ))}
        </nav>
      </div>

      <article className={styles.doc}>
        <section id="which" className="panel">
          <h2>Which tool?</h2>
          <dl className={styles.pick}>
            <dt>
              <Link href="/mission-craft-planner">Artifact Attainment Planner</Link>
            </dt>
            <dd>
              &ldquo;I want a specific artifact, stone or ship level. What do I send and craft, and when will I have
              it?&rdquo;
            </dd>
            <dt>
              <Link href="/xp-ge-craft">Craft XP Efficiency Planner</Link>
            </dt>
            <dd>
              &ldquo;What should I craft for crafting XP, for the fewest Golden Eggs, without spending what I&apos;m
              saving?&rdquo;
            </dd>
            <dt>
              <Link href="/ship-timer">Ship Return Planner</Link>
            </dt>
            <dd>&ldquo;If I launch now, when is each ship back, and is that while I&apos;m asleep?&rdquo;</dd>
          </dl>
          <p>
            The two planners read your game through your <a href="#words">EID</a>, so a plan starts from your own ships,
            stars, research and inventory. Leave it blank to try a demo.
          </p>
        </section>

        <section id="game" className="panel">
          <h2>The game in brief</h2>
          <p className="muted">The facts the planners are built on. Each tool&apos;s ? help links back here.</p>

          <div className={styles.concepts}>
            <div>
              <h3 id="ships">Ships, slots and lengths</h3>
              <p>
                You fly up to 3 missions at once. Each of the 11 ships unlocks after enough launches of the one before
                (and enough Soul Eggs). Missions come in three lengths: Short, Standard and Extended. FTL research
                shortens them by up to 60%, but only for the Quintillion Chicken and later ships.
              </p>
            </div>
            <div>
              <h3 id="stars">Stars</h3>
              <p>
                Every launch earns its ship points toward the next star: 1 for a short, 1.4 standard, 1.8 extended.
                Stars raise how much a ship carries and the quality of what it finds, and an 8-star Henliner takes over
                a year of launches. That&apos;s why a plan may level a ship before farming with it.
              </p>
            </div>
            <div>
              <h3 id="drops">Drops and targets</h3>
              <p>
                A returning ship brings artifacts, stones and ingredients. An FTL ship can be aimed at one family (its
                target): more of that family, slightly lower quality of everything. The odds come from players who share
                their mission drops through wasmegg&apos;s Rockets Tracker, split by ship, length, stars and target.
              </p>
            </div>
            <div>
              <h3 id="averages">Expected, not promised</h3>
              <p>
                Plans use expected drops, averaged over thousands of missions: 2.4 expected copies may come back as 1 or
                as 4. So update a plan as ships land. Shiny counts too thin to trust (seen fewer than 5 times in a
                sample) count as none.
              </p>
            </div>
            <div>
              <h3 id="crafting">Crafting</h3>
              <p>
                Crafting costs Golden Eggs (GE). Each item gets cheaper the more of it you&apos;ve crafted, down to 10%
                of its price at 300 crafts. Every craft earns crafting XP, and crafting level (1–30) does one thing: it
                raises your odds of crafting a shiny. Crafting sales take 30% off for a day, every other Sunday.
              </p>
            </div>
            <div>
              <h3 id="shiny">Shinies</h3>
              <p>
                Rare, epic and legendary copies. A craft&apos;s chance of one grows with crafting level and with your
                crafts of that item (up to 400), and never passes 10% a rarity. Some T4s can&apos;t drop and must be
                crafted, such as the Book of Basan and the Deflector. The game only crafts with a shiny after you demote
                it, and what it auto-crafts as an ingredient is never shiny.
              </p>
            </div>
            <div>
              <h3 id="consume">Consuming</h3>
              <p>
                Consuming destroys an artifact for stone fragments and sometimes whole stones (stones themselves give
                GE). The Attainment planner can consume spare artifacts when you have stone goals.
              </p>
            </div>
            <div>
              <h3 id="dubcap">Dubcaps</h3>
              <p>
                A 48-hour event that doubles mission capacity: every launch made during it brings twice the drops (stars
                don&apos;t double). It starts on a Sunday at 9 AM Pacific, every four to six weeks, often with a
                crafting sale, and some are for Ultra players only. There&apos;s no official schedule. A ship still out
                when it starts misses it, so players stop sending long missions beforehand, and on Path of Virtue they
                save fuel for it. The Attainment planner fills in the likeliest date from the gaps between past dubcaps.
              </p>
            </div>
            <div>
              <h3 id="path-of-virtue">Path of Virtue</h3>
              <p>
                A second farm with its own artifacts; stars and crafting progress are shared with your home farm. Its
                ships launch only from the Egg of Humility, burning the other virtue eggs from their own fuel tank (as
                big as your home tank). Refilling means shifting the farm to each egg in turn, and every shift costs
                Soul Eggs, more each time. So there fuel, not GE, is the limit: an extended Henerprise burns 70T, seven
                to a 500T tank, and plans count shifts.
              </p>
            </div>
          </div>
        </section>

        <section id="aap" className="panel">
          <h2>Artifact Attainment Planner</h2>
          <p className={styles.answers}>
            Tell it what you want; it plans the launches and crafts that get you there soonest, and says when.
          </p>

          <h3>Use it</h3>
          <ol>
            <li>Enter your EID and pick the farm: Main farm or Path of Virtue.</li>
            <li>
              Add goals. A goal is <b>copies</b> (that many more), a <b>craft count</b> (all-time crafts of an item: 300
              maxes its discount, 400 its shiny luck), a <b>shiny</b> chance (say, 50% of at least one legendary), or{" "}
              <b>Max stars</b> for a ship.
            </li>
            <li>
              Build plan. As ships come back, Check progress, then Update plan: drops are{" "}
              <a href="#averages">averages</a>, so it re-plans from what you really got.
            </li>
          </ol>

          <h3>Read the plan</h3>
          <ul>
            <li>
              <b>The top cards:</b> when you&apos;ll be done, and the GE its crafts cost.
            </li>
            <li>
              <b>Craft plan:</b> per item, what&apos;s needed, what you have, what to craft and what missions should
              bring. Goal artifacts show their shiny odds.
            </li>
            <li>
              <b>Mission plan:</b> what to launch and at which target. The timeline shows your 3 slots; &ldquo;in
              air&rdquo; blocks are ships already out.
            </li>
            <li>
              <b>Prep launches:</b> launches that unlock or level a ship first.
            </li>
            <li>
              <b>Fuel tanks</b> (Path of Virtue): what to fill, when to shift, and which launches each tank pays for.
            </li>
            <li>
              <b>Planner notes:</b> the plan&apos;s assumptions, and anything it leaves short.
            </li>
          </ul>

          <h3>Why it plans this way</h3>
          <ul>
            <li>
              <b>Missions and crafts are solved together.</b> Farming T1 gold to craft up can beat waiting for a T3
              drop, or the reverse, and leveling a ship can beat flying it now. The planner weighs every mix your ships
              allow.
            </li>
            <li>
              <b>Untargeted is often right.</b> A target lowers the quality of everything else the ship brings, and
              those other drops feed your ingredients. The plan picks each launch&apos;s target from the data.
            </li>
            <li>
              <b>Ships in the air count.</b> Their expected drops are already yours, and their slots stay busy until
              they land.
            </li>
            <li id="ge-or-time">
              <b>Save GE or save time.</b> Crafting is instant but costs GE; farming is free but slow. The slider sets
              that trade on the main farm. Path of Virtue plans are always the fastest within your shift cap.
            </li>
          </ul>

          <h3>Settings, and when to use them</h3>
          <dl className={styles.settings}>
            <dt>Finish by</dt>
            <dd>You have a deadline. Goals that don&apos;t fit are left short and listed.</dd>
            <dt>Include one dubcap</dt>
            <dd>
              Plan the launches that go into a <a href="#dubcap">dubcap</a>. Start moves to Dubcap start, on the
              likeliest date (pick another if you know better), and the plan covers the wait too: which sends to stop
              before it, and on Path of Virtue what fuel to keep.
            </dd>
            <dt>Avoid sends while I sleep</dt>
            <dd>Launches only while you&apos;re up; a slot that frees overnight waits for morning.</dd>
            <dt>Locked launches</dt>
            <dd>
              Launches you&apos;ll make anyway (&ldquo;which targets for my next 2 Exhens?&rdquo;). Send only these
              makes them a fixed budget, such as what your fuel allows.
            </dd>
            <dt>Ingredient sources, Consumption, Ships</dt>
            <dd>What the plan may use: your shinies, slotted stones, artifacts to consume, ships and lengths.</dd>
            <dt>Artifacts: only crafted</dt>
            <dd>
              You want to craft your entire goal without counting ship drops (e.g. because you&apos;re raising craft
              count for shiny odds).
            </dd>
            <dt>Customize profile</dt>
            <dd>What-if plans: research you&apos;re about to buy, stars you&apos;ll have next week.</dd>
            <dt>Shift cap, Initial tank</dt>
            <dd>
              Path of Virtue: the most shifts you&apos;ll pay for, and whether to plan from your tank now or from the
              best first fill.
            </dd>
            <dt>Save / Load plan file</dt>
            <dd>Move a plan to another device, or keep a copy.</dd>
          </dl>
        </section>

        <section id="xp" className="panel">
          <h2>Craft XP Efficiency Planner</h2>
          <p className={styles.answers}>
            Finds the crafts that earn the most crafting XP for your Golden Eggs from what you own.
          </p>

          <h3>Use it</h3>
          <ol>
            <li>Enter your EID and press Calculate.</li>
            <li>
              Optional: a <b>GE budget</b> gets each plan the most XP it can within it. <b>Keep for your goals</b> holds
              back what you&apos;re saving (the gold for your next Gusset, say), and <b>Pre-plan ship sends</b> plans
              with loot you&apos;re about to collect. Import my AAP plan sends brings in the launches from your
              Attainment plan.
            </li>
          </ol>

          <h3>Read the plan</h3>
          <ul>
            <li>
              <b>Max GE Efficiency</b>: the best XP per GE first. Follow Standalone Craft Options from the top, and drag
              Min XP / GE to stop where crafts get too expensive for you.
            </li>
            <li>
              <b>Max XP</b>: the most XP your inventory can make, whatever the GE. Follow the Max-XP Craft Order:
              unindented rows you craft by hand, in order; indented rows are what the game auto-crafts for them.
            </li>
            <li>Each plan&apos;s crafting level bar shows where it leaves you.</li>
            <li>
              <b>Craft Information</b> shows progress toward 300 crafts (cheapest) and 400 (best shiny odds).
              Leggies counts owned copies, including slotted ones. Filter to missing legendaries and use <b>50% L</b>
              to save ingredients with Craft later. To 50% L estimates how many more manual crafts give you a 50%
              chance of at least one legendary. Each calculation starts from your current craft count and XP.
            </li>
          </ul>

          <h3>Why it plans this way</h3>
          <ul>
            <li>
              <b>XP buys shiny odds</b>, and nothing else: at level 30 a shiny craft is up to 10 times likelier.
              It&apos;s a long game, and most players start it once their best ships are flying.
            </li>
            <li>
              <b>XP per GE favors</b> high-tier crafts and items you&apos;ve crafted many times, since each craft makes
              the next one cheaper.
            </li>
            <li>
              <b>Craft by hand what you want shiny.</b> Auto-crafted ingredients can&apos;t be shiny.
            </li>
            <li>
              <b>Keep gold, geodes and titanium</b> is off by default. Turn it on under Keep for your goals to
              reserve those materials after your goals get first pick. To save ingredients for a specific artifact,
              add it as a goal and select Craft later.
            </li>
            <li>On a crafting-sale Sunday, tick 30% off crafting sale.</li>
          </ul>
        </section>

        <section id="ship-returns" className="panel">
          <h2>Ship Return Planner</h2>
          <p className={styles.answers}>
            Shows when each ship would be back, and whether that lands while you&apos;re asleep.
          </p>
          <h3>Use it</h3>
          <p>
            Set the launch time (Use now), your FTL level and your sleep hours. Click a return time to plan the next
            launch from it; Undo steps back.
          </p>
          <h3>Why</h3>
          <p>
            A ship that lands while you sleep leaves its slot idle until you wake, so pick lengths that land when you
            can relaunch. FTL shortens only the Quintillion Chicken and later ships. Colors show where each return lands
            in your day; the legend is above the table.
          </p>
        </section>

        <section id="words" className="panel">
          <h2>Words you&apos;ll see</h2>
          <dl className={styles.words}>
            {WORDS.map(([word, meaning]) => (
              <div key={word}>
                <dt>{word}</dt>
                <dd>{meaning}</dd>
              </div>
            ))}
          </dl>
          <p className="muted">
            Drop data: mission drop collection, from Menno via wasmegg. Game rules: the Egg, Inc. wiki and the
            game&apos;s own config.
          </p>
        </section>
      </article>
    </main>
  );
}
