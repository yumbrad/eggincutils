**Changelist**

- New **How it works** page (linked from the home page and every tool): which tool answers which question, the game
facts the planners are built on (ships, stars, targets, crafting, shinies, dubcaps, Path of Virtue), how to read each
plan, and why it plans the way it does. Controls' **?** help links to the reason behind them.
- Various bug fixes

**Ship Return Planner**

- Remembers your FTL level, view and sort, and shares bedtime and wake-up with the Artifact Attainment Planner's sleep
option, so they're set once.
- A legend explains the return colors.

**Craft XP / XP-GE Planner**

- **Keep gold, geodes and titanium** is now off by default. This setting resets once for existing users.
Turn it back on under Keep for your goals to reserve those materials for your goals and see the XP cost.
- **GE budget**: both plans get the most XP they can for at most that many GE (type 5M, 1.2B or a plain number). Max XP
solves for it; Max GE Efficiency crafts its best rows until the next craft would go over.
- **Craft Information** (formerly Craft counts): every craftable artifact's crafts so far, the next craft's price, crafts
left to 300 (cheapest crafts) and 400 (best shiny odds), and one craft's shiny odds now and at 400. **Aim for** 300 or 400
adds the craft-count goal in one click.
- See how many legendary copies you own, including slotted ones, and filter to missing legendaries.
**50% L** adds a Craft later goal that saves ingredients for a 50% chance of at least one legendary from manual crafts.
- **Slotted** is one setting for both planners again, off by default in both: the game only crafts with loose stones.
Before, each planner had its own default and could switch the other's.
- Max XP is first again in the summary row, followed by Max GE Efficiency and its slider.
Each crafting level box says which plan it follows.
- Changing an ingredient option or the inventory source after a Calculate now says the plan needs recalculating.
- **?** help on the ingredient options, the crafting sale and both plans, tappable on phones.

- Ships in the air that launched in a dubcap now show as **dubcap ×2** in the send list, on their own row. Their
doubled drops were already counted; the list just didn't say so.

- Pre-plan ship sends can fly in a dubcap: tick **Dubcap ×2** when adding a send for double drops.
  - Importing an AAP plan keeps its dubcap launches' multiplier (they used to come in at single drops) and
now includes the partly fueled virtue ship.

- Added **Include as ingredients** controls with separate toggles for **Slotted stones** and **Stone
fragments**.
  - Stone fragments can now be excluded from XP craft planning.
  - Preferences persist.

- Added crafting XP/level summaries to the planner tables.
  - Shows **Current** and **Post plan** crafting level + total XP.
  - Includes a progress bar to the next level.
  - Added zoom controls to switch between current-level progress and full Level 1-30 progress.
  - Crafting XP is now read from the player profile/EID data.

- Reworked the **Max-XP Craft Order** table.
  - **Tree view**: unindented rows are manual crafts; indented rows are actual auto-crafts.
  - **Flat view**: one row per crafted artifact, useful for sorting and analysis.
  - Flat view headers are sortable by artifact, tier, manual crafts, auto crafts, XP, GE cost, net
remaining, and used-by.

- Fixed the “promotion” issue in Max-XP craft plans.
  - If you already own intermediate artifacts, the plan now still schedules any remaining optimal manual
crafts instead of hiding them as if they would auto-craft under a parent.
  - This fixes cases like already-owned T3 deflectors causing the displayed manual plan to under-deliver
XP.

- Added **Max crafts** limits to Max-XP plans.
  - Available in Tree and Flat views.
  - Blank means unlimited.
  - `0` prevents that artifact from being crafted at all, including as an auto-crafted ingredient for
parent crafts.

- Added better ingredient visibility.
  - Hover craft/count values to see starting inventory, inventory consumed, used-by, and consumes details.
  - Artifact names now show crafting recipe tooltips where applicable.
  - Added an **Ingredients consumed from inventory by this plan** section for base/un craftable
ingredients.

- Improved Standalone Craft Options.
  - Moved into a collapsible drawer.
  - Open/closed state persists.
  - The post-plan XP box reflects the **Max GE Efficiency Plan** for the standalone table.

**Artifact Attainment / Mission Craft Planner**

- **Dubcap start** fills in the likeliest next dubcap instead of next Sunday. Regular dubcaps start on a crafting-sale
Sunday 4, 6 or 8 weeks after the last one, and the hint gives each likely Sunday's odds from those gaps (today: Dec 27
60%, Jan 10 35%), with a click to switch. A date you set yourself stays.
- Ticking **Include one dubcap** with no dubcap running now sets Start to Dubcap start, so the plan is timed to the real
event. Start at Now still plans one that begins as soon as your slots are free, and now says so.

- **?** help on Inventory source, Ingredient sources, Consumption, Ships, Artifacts: only crafted, the Save GE / Save
time slider and Faster solve. "Horizon progression plan" is now **Prep launches**, with readable reasons ("Level 8",
"Unlock Atreggies Henliner") and lengths. "Add target" is now **Add goal**.

- Shiny odds now count dubcap drops at their real size: a planned dubcap launch's drops are multiplied by the
event's multiplier, and a ship in the air that launched in a dubcap by its own. They used to count at normal
capacity, which could understate the chance by a lot in a dubcap-heavy plan.

- A dubcap that starts later (Start **Dubcap start**, or a **Set time** before it) now plans the wait too: each
slot flies sends that are back 15 minutes before the dubcap starts, at normal drops. The dubcap panel lists them
per slot under **Before the dubcap**, so a slot's last one there is the last send before the dubcap (when to stop
sending Exliners). In Path of Virtue they come out of the tanks ahead of the dubcap's own launches.
  - The dubcap is pinned to the start you give it: a slot still busy then (prep, or a ship in the air) joins it
when that's back. A finish time counts from the plan's start.
  - With **Avoid sends while I sleep**, the sends before it leave only while you're up.

- Start **Set time** with **Include one dubcap** now asks when the dubcap starts (it fills in the likely Sunday 9 AM
Pacific). A set time inside the dubcap gets only what's left of it: start 30 minutes in, and the last event launch
leaves 5 minutes before it really ends, not 30 minutes after. A set time before it waits for it, as **Dubcap start**
does.
  - The plan used to start the dubcap at your set time, so its event launches ran past the real end and were counted
at double drops.

- Plans consider more targets from families none of your goals use. T1 geodes now come from Cornish-Hen Corvette
shorts targeting Solar titanium, not untargeted BCR shorts.
  - Only the one with the most recorded drops used to be a candidate, on the theory that targeting another family
can't change your items' rates. The loot data says it does: on 4★ CHC shorts, T1 geodes are 11.4% of a Gold
meteorite target's drops and 12.5% of a Solar titanium one's.
  - Now, for each item, the target whose recorded drops best support a high share stays a candidate (its share less
two standard errors). A high share read off few drops doesn't beat a slightly lower one read off many.
  - A target kept for one item never counts more of another item than that item's best-supported target drops.
  - Such a target stays only when it beats untargeted and your goals' own targets at that item. Path of Virtue plans,
which keep only a few launches per item, could fill those places with one ship's near-identical targets and lose the
other ships: three goals planned 4 days slower than the same three plus a fourth.
  - Path of Virtue plans also keep the best target of each of the top four ship lengths per item, not only the top
four targets.

- **Avoid sends while I sleep** now applies to the dubcap too: its launches leave only while you're up, at least 15
minutes before bed. The plan fits the event around your nights (two Defihent shorts before an extended Henerprise
from a noon start, say) and fits only what they leave room for; the rest fly after the event at normal drops.
  - Launches that would have left after the event's last-launch time were still counted at double drops.
  - With Start set to **Dubcap start**, the timeline keeps the event's launches where the plan put them, so none
fall past the cutoff.

- The craft plan has a **Craft XP** column: each row's planned crafts times that artifact's XP, with the plan's total
and the crafting level it takes you to. Crafts of an artifact's ingredients count on their own rows, not again on
the artifact's.
  - **From Consumption** and **Consumed** are now one **Consumption** column: **+** for stones and fragments you get by
consuming artifacts, **−** for artifacts the plan consumes.

- In-air ships that launched in a dubcap get a **dubcap** tag and a row of their own.

- Added **Locked launches** under Ships: launches the plan has to make, at least this many, whatever else it picks.
  - Each row is a count, ship, length and target, or **Any target** to let the planner pick the best one for your
goals (e.g. "which targets for my next 2 extended Henerprises?").
  - They fly first, once your ships in the air return (before a fresh dubcap). Tick **Dubcap** to fly them in the
event instead; ticking it turns on Include one dubcap. With a dubcap already running, unticked ones fly after it.
  - 🔒 marks them in the mission plan, tanks and timelines.
  - A ship and length that Ships leaves out flies only its locked launches.
  - The plan says when a dubcap can't hold the launches locked in it.

- The tank card's **Edit** can now fill the tank past its capacity: the plan's first tank uses all of it with no
shift counted, for fuel you'll add on a later trip.

- A **Max stars** goal now flies its ship even when Ships leaves that ship out (a plan said 2422 days).

- Added **Max stars** goals: pick "Max stars · <ship>" in the goals list (only ships short of their top
stars are offered) and the plan launches that ship enough to max it, alongside your other goals.
  - Under a shift cap it counts like any goal: the plan gets as close as the cap allows and says how many
launch points are left.

- **Check progress** atop Mission plan reads your backup and marks the launches you've flown since the
plan was built (e.g. 12/36 on each row), matched by ship, length and target.
  - Launches that aren't in the plan are listed, with a nudge to update the plan.

- **Save plan file / Load plan file** under the Build button: take a plan with its goals and settings to
another device, or keep it as a backup. Download solve snapshot files load too.

- Ship progression now shows only the ships the plan moves: stars before → after, launches, points, and
how far each is from its next star. Ships the plan unlocks say so.

- Planner notes are collapsed under a chevron.

- Fixed **Include one dubcap** failing on big main-farm plans ("Dubcap planning failed … Time limit reached").
  - Its solves had 30 seconds where large goal sets need a few minutes, as they do without the dubcap; they
now get up to 10 minutes.

- Fixed Path of Virtue plans within a shift cap failing ("tank planning failed") when a ship levels up
partway through a plan with a crafted goal.

- A tab left open across a deploy now says a newer version is live and offers a reload, so it can't keep
planning with the old planner.

- Path of Virtue plans that can't finish every goal within the shift cap now spend the fuel left over on
launches toward the goals left short.
  - The plan for the goals it can finish is unchanged; the extra launches go on top, with no more shifts.
  - They pick the targets that get the next craft furthest along, and a note says how far each goal gets
(e.g. "about 43% of its next craft's ingredients").

- With **Include one dubcap**, a partly fueled ship is now the event's first launch, with the event's drops.
  - A fresh event: it launches at the event's start in slot 1, after any prep.
  - A live event: it launches now (or when the first slot frees up), when the tank already holds the rest of
its fuel; otherwise it still launches first, before the event's launches.

- Path of Virtue plans now read a **partly fueled ship** from your backup and launch it first, with
the target it was fueled for and at the stars its ship has now.
  - Only the fuel it still lacks comes from the tank, so the eggs already in it no longer take tank room.
  - Its drops count toward the plan like a ship in the air, and its launch counts toward leveling.
  - The tank card shows the ship and what it holds.

- Plans no longer chase lucky loot samples.
  - Of the targets whose family none of your goals use, only the one with the most recorded drops stays
a candidate: targeting another family can't change your items' rates, so any edge between them is noise.
  - A target needs 20 launches' worth of recorded drops at the ship's biggest capacity (top stars,
Zero-G 10) before the planner can choose it, as wasmegg's optimizer asks.
  - Shiny odds ignore rare and epic drop counts under 5 per loot bucket, as legendaries already did.
  - Shiny odds tooltips show the chance from crafting alone and from drops alone, and say when crafts
can no longer come out exactly rare.

- **Include one dubcap** now plans into a dubcap that is already running.
  - The event's end time, multiplier and Ultra-only flag come from the game's event calendar (the same
feed wasmegg's events page uses); Ultra-only events count only for Ultra subscribers.
  - Free slots launch right away; a slot with a ship in the air (or prep) joins when it returns, and
every event launch leaves at least five minutes before the event ends.
  - Ships already in the air during the event keep the doubled drops recorded at launch.
  - With no event running, plans use one fresh 48-hour event as before.

- Added **Include one dubcap**: optimize launches in one fresh 48-hour event with exactly double
the drops, including shorter missions where they help your goals.
  - Shows launch and return times for all three slots, with a five-minute launch margin.
  - Starts after prep and current missions return; calendar waiting is excluded.
  - Fuel and leveling points count each physical launch once. Event drops use starting stars;
ordinary missions can benefit from leveling after the event's ships return.
  - Works with shift-capped partial plans, comparisons, saved plans and solve snapshots.

- Path of Virtue plans now stay within the selected shift cap. If all goals cannot be reached,
the planner maximizes goal completion and shows each shortfall in the prominent warning.
  - Complete-plan shift counts remain suggestions; the user chooses whether to raise the cap.
  - Copy, craft-count and shiny-chance goals share the cap, with ingredients fully supplied for
every planned craft.

- Added **craft-count goals** to the Goals card.
  - Each target row has a mode chip: **copies** (how many more to end up with, the old behaviour) or
**craft count** (an all-time craft-count goal, e.g. the 300 that maxes an artifact's crafting discount).
  - The plan crafts the difference from the count already on your save, so the same goal works from any
device without checking your craft count by hand.
  - Copies a higher tier consumes still count toward the goal, so chasing 300 T3 crafts while also
building T4s does not over-craft.
  - The row shows how many you have crafted so far; the craft table and plan notes show the goal, the
count before the plan, and the count after it.
  - Only tiers that can be crafted offer the chip; mission drops never count, since they do not raise a
craft count.

- Added **Fragments** as a separate ingredient/source category next to R / E / L / Slotted.
  - Inventory stone fragments can be included/excluded.
  - Dropped stone fragments can be included/excluded.
  - These preferences persist.

- Added large-quantity acceleration for **Faster, less optimal solve**.
  - Fast mode solves a smaller representative quantity, scales the mission/craft pattern, and reports the
acceleration in plan notes.
  - Scaled plans now recalculate GE cost, remaining demand, projected ship levels, mission rows, and
available combos from the scaled output.

- Added progression-aware replay for scaled mission plans.
  - Replays repeated launches through projected ship level gains.
  - Swaps in higher-star mission yields when ship level changes make them available.
  - Prunes repeated launches once expected mission drops cover the remaining demand.

- Improved normal-mode candidate quality for large requests.
  - Normal mode now tests scaled small-block incumbent candidates in addition to the full-quantity solve.
  - If the scaled/replayed incumbent beats the full solve, normal mode adopts it before GE polish.
  - This helps catch cases where LP screening ranks the better repeated-pattern candidate too low.

- Capped normal-mode GE polish.
  - GE polish now uses a conservative 20-second solver time limit.
  - Fast mode skips GE polish entirely to preserve speed.
  - If polish times out or fails, the baseline integer plan is kept.

- Fixed mission timeline display behavior.
  - The top **Expected mission time** KPI now uses the backend planner model total instead of the UI
timeline heuristic.
  - The visual 3-slot timeline now schedules longer launch blocks first and assigns work to the shortest
current slot, reducing display-only lane imbalance.
  - Timeline placement now preserves star-level order within each ship/duration chain, so a later higher-star
block cannot be displayed before its lower-star prerequisite block just because it is longer.

- Added monolithic incumbent checks from mixed-solver choices.
  - After the mixed plan is assembled, the planner now solves single-combo monolithic candidates for the
ship/duration/target combos it actually selected.
  - If one of those monolithic candidates compares better on the active GE/time priority, it replaces the
mixed result.
  - The check is capped to a small number of chosen combos and runs in both normal and fast solve modes.
