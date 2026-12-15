"use client";

import React, { JSX, useMemo, useState } from "react";
import { getArtifactDisplayData } from "../../lib/artifact-display";
import {
  buildTargetOptions,
  CRAFT_DISCOUNT_MAX_COUNT,
  CRAFT_GOAL_DEFAULT_COUNT,
  goalRowMode,
  MAX_TARGET_ROWS,
  normalizedTargetQuantity,
  type PlannerTargetRow,
  type TargetOption,
} from "../../lib/goal-rows";
import { itemIdTakesCraftCountGoal } from "../../lib/recipes";
import {
  craftChanceOrBetter,
  craftingLevelForXp,
  craftingRarityMult,
  SHINY_RARITY_LABELS,
  shinyRaritiesFor,
  type ShinyRarity,
} from "../../lib/shiny-odds";
import { craftPriceAt } from "../../lib/xp-ge-optimize";
import HelpTip from "../help-tip";
import styles from "./page.module.css";

/**
 * "Craft counts": each craftable artifact's all-time crafts against the two
 * counts players aim for, 300 (the GE discount stops growing) and 400 (shiny
 * luck stops growing), with one-click craft-count goals for "Keep for your goals".
 */

const ARTIFACT_OPTIONS = buildTargetOptions().filter((option) => itemIdTakesCraftCountGoal(option.itemId));
const AIM_COUNTS = [CRAFT_DISCOUNT_MAX_COUNT, CRAFT_GOAL_DEFAULT_COUNT];
const TOP_RARITY_LABELS: Record<ShinyRarity, string> = { rare: "R+", epic: "E+", legendary: "L" };

type SortKey = "artifact" | "crafted" | "price" | "to300" | "to400";

type CraftCountRow = {
  option: TargetOption;
  order: number;
  crafted: number;
  price: number;
  discount: number;
  to300: number;
  /** Null when more crafts can't raise its shiny odds: it can't be shiny, or the level already caps them at 10%. */
  to400: number | null;
  odds: Array<{ rarity: ShinyRarity; now: number; at400: number }>;
  goal: number | null;
};

function formatOdds(chance: number): string {
  const percent = chance * 100;
  if (percent <= 0) {
    return "0%";
  }
  if (percent >= 10) {
    return `${Math.round(percent)}%`;
  }
  return percent >= 1 ? `${percent.toFixed(1)}%` : `${Number(percent.toPrecision(2))}%`;
}

/** Rows still short of the count first, nearest first; then rows already there; then rows it doesn't apply to. */
function compareRemaining(left: number | null, right: number | null): number {
  const rank = (value: number | null) => (value == null ? 2 : value === 0 ? 1 : 0);
  return rank(left) - rank(right) || (left ?? 0) - (right ?? 0);
}

function compareRows(left: CraftCountRow, right: CraftCountRow, key: SortKey): number {
  switch (key) {
    case "crafted":
      return right.crafted - left.crafted;
    case "price":
      return right.price - left.price;
    case "to300":
      return compareRemaining(left.to300, right.to300);
    case "to400":
      return compareRemaining(left.to400, right.to400);
    default:
      return 0;
  }
}

export default function CraftCounts({
  craftCounts,
  craftingXp,
  craftingSale,
  goalRows,
  onAimFor,
}: {
  /** All-time crafts by item key; null until a calculate loads them. */
  craftCounts: Record<string, number> | null;
  craftingXp: number | null;
  craftingSale: boolean;
  goalRows: PlannerTargetRow[];
  /** Add a craft-count goal for the item, or move its existing one to this count. */
  onAimFor: (itemId: string, count: number) => void;
}): JSX.Element {
  const [open, setOpen] = useState<boolean>(false);
  const [sortKey, setSortKey] = useState<SortKey>("to400");
  const [reversed, setReversed] = useState<boolean>(false);

  const level = craftingXp != null ? craftingLevelForXp(craftingXp) : null;
  const rows = useMemo<CraftCountRow[] | null>(() => {
    if (!craftCounts) {
      return null;
    }
    const rarityMult = craftingRarityMult(level ?? 1);
    return ARTIFACT_OPTIONS.map((option, order) => {
      const crafted = Math.max(0, Math.round(craftCounts[option.itemKey] || 0));
      const { discountedCost, discountPercent } = craftPriceAt(option.itemKey, crafted, craftingSale);
      const goalRow = goalRows.find((row) => row.itemId === option.itemId && goalRowMode(row) === "crafts");
      const odds = shinyRaritiesFor(option.itemKey).map((rarity) => ({
        rarity,
        now: craftChanceOrBetter(option.itemKey, rarity, rarityMult, crafted),
        at400: craftChanceOrBetter(option.itemKey, rarity, rarityMult, CRAFT_GOAL_DEFAULT_COUNT),
      }));
      const to400 = Math.max(0, CRAFT_GOAL_DEFAULT_COUNT - crafted);
      return {
        option,
        order,
        crafted,
        price: discountedCost,
        discount: discountPercent,
        to300: Math.max(0, CRAFT_DISCOUNT_MAX_COUNT - crafted),
        to400: to400 > 0 && !odds.some((entry) => entry.at400 > entry.now) ? null : to400,
        odds,
        goal: goalRow ? normalizedTargetQuantity(goalRow.quantityInput) : null,
      };
    });
  }, [craftCounts, craftingSale, goalRows, level]);

  const sortedRows = useMemo(() => {
    if (!rows) {
      return null;
    }
    const sorted = [...rows].sort((left, right) => compareRows(left, right, sortKey) || left.order - right.order);
    return reversed ? sorted.reverse() : sorted;
  }, [rows, sortKey, reversed]);

  const goalRowCount = goalRows.filter((row) => row.itemId).length;
  const at400 = rows?.filter((row) => row.to400 === 0).length ?? 0;
  const at300 = rows?.filter((row) => row.to300 === 0).length ?? 0;
  const summary = rows ? `${at400} at 400 · ${at300} at 300+` : "Calculate to load";

  function sortBy(key: SortKey): void {
    if (key === sortKey) {
      setReversed((previous) => !previous);
      return;
    }
    setSortKey(key);
    setReversed(false);
  }

  function sortHeader(label: React.ReactNode, key: SortKey, title: string, className?: string): JSX.Element {
    const active = sortKey === key;
    return (
      <th className={className} aria-sort={active ? (reversed ? "descending" : "ascending") : undefined}>
        <button
          type="button"
          className={`${styles.tableSortButton} ${active ? styles.tableSortButtonActive : ""}`}
          onClick={() => sortBy(key)}
          title={title}
        >
          {label}
          {active && (
            <span className={styles.tableSortArrow} aria-hidden="true">
              {reversed ? "▲" : "▼"}
            </span>
          )}
        </button>
      </th>
    );
  }

  return (
    <details
      className={`${styles.prePlanDrawer} ${styles.craftCountsDrawer}`}
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className={styles.prePlanSummary}>
        <span className={styles.prePlanTitleRow}>
          <span className={styles.prePlanCaret} aria-hidden="true">
            ▶
          </span>
          <span>Craft counts</span>
        </span>
        <span className={styles.prePlanSummaryMeta}>{summary}</span>
      </summary>
      <div className={styles.prePlanDrawerBody}>
        <div className={styles.craftCountsIntro}>
          <span className={styles.prePlanMeta}>
            Your crafts of each artifact so far. At 300 a craft costs its least; at 400 its shiny odds stop rising.
            {level != null && <> Shiny odds are for one craft at crafting level {level}, now and at 400.</>}
          </span>
          <HelpTip label="Craft counts" more="/how-it-works#crafting">
            The GE discount grows with every craft of an item until 300 (10% of the base price). Shiny luck grows until
            400 crafts. Aim for adds a craft-count goal under Keep for your goals, so the XP plan makes those crafts
            first. Craft by hand what you want shiny: auto-crafted ingredients can&apos;t be.
          </HelpTip>
        </div>
        {!sortedRows ? (
          <div className={styles.prePlanMeta}>Calculate to load your craft counts.</div>
        ) : (
          <div className={styles.craftCountsScroll}>
            <table className={`${styles.resultsTable} ${styles.craftCountsTable}`}>
              <thead>
                <tr>
                  {sortHeader("Artifact", "artifact", "Sort by family and tier")}
                  {sortHeader("Crafted", "crafted", "Sort by crafts so far", styles.num)}
                  {sortHeader("Next craft", "price", "Sort by the next craft's GE price", styles.num)}
                  {sortHeader("To 300", "to300", "Crafts left until the GE discount stops growing", styles.num)}
                  {sortHeader("To 400", "to400", "Crafts left until shiny odds stop rising", styles.num)}
                  <th>Shiny odds</th>
                  <th>Aim for</th>
                </tr>
              </thead>
              <tbody>
                {sortedRows.map((row) => {
                  const display = getArtifactDisplayData(row.option.itemKey);
                  const top = row.odds[row.odds.length - 1];
                  const aims = AIM_COUNTS.filter(
                    (count) =>
                      count > Math.max(row.crafted, row.goal ?? 0) &&
                      (count !== CRAFT_GOAL_DEFAULT_COUNT || row.to400 != null),
                  );
                  const full = row.goal == null && goalRowCount >= MAX_TARGET_ROWS;
                  const oddsTitle = row.odds
                    .map(
                      (entry) =>
                        `${SHINY_RARITY_LABELS[entry.rarity]}${entry.rarity === "legendary" ? "" : " or better"}: ${formatOdds(
                          entry.now,
                        )} a craft now${row.to400 ? `, ${formatOdds(entry.at400)} at 400 crafts` : ""}`,
                    )
                    .join("\n");
                  return (
                    <tr key={row.option.itemId}>
                      <td>
                        <span className={styles.artifactCell}>
                          {display && (
                            <img
                              src={display.smallIconUrl}
                              alt=""
                              className={styles.artifactIconThumb}
                              loading="lazy"
                            />
                          )}
                          <span className={styles.artifactText}>{row.option.label}</span>
                        </span>
                      </td>
                      <td className={styles.num}>{row.crafted.toLocaleString()}</td>
                      <td
                        className={styles.num}
                        title={`${Math.round(row.discount * 100)}% off the base price${craftingSale ? ", with the 30% sale" : ""}`}
                      >
                        {row.price.toLocaleString()}
                      </td>
                      <td className={styles.num}>
                        {row.to300 === 0 ? <span className={styles.craftCountDone}>✓</span> : row.to300}
                      </td>
                      <td className={styles.num}>
                        {row.to400 === 0 ? (
                          <span className={styles.craftCountDone}>✓</span>
                        ) : row.to400 == null ? (
                          <span
                            className={styles.craftCountOddsLater}
                            title={
                              row.odds.length === 0
                                ? "This one can't be shiny"
                                : "Your crafting level already gives it the most shiny odds (10% a rarity)"
                            }
                          >
                            –
                          </span>
                        ) : (
                          row.to400
                        )}
                      </td>
                      <td className={styles.craftCountOdds} title={oddsTitle || undefined}>
                        {top ? (
                          <>
                            {TOP_RARITY_LABELS[top.rarity]} {formatOdds(top.now)}
                            {row.to400 != null && row.to400 > 0 && (
                              <span className={styles.craftCountOddsLater}> → {formatOdds(top.at400)}</span>
                            )}
                          </>
                        ) : (
                          "–"
                        )}
                      </td>
                      <td>
                        <span className={styles.craftCountAim}>
                          {row.goal != null && <span className={styles.craftCountGoal}>Goal {row.goal}</span>}
                          {aims.map((count) => (
                            <button
                              key={count}
                              type="button"
                              disabled={full}
                              onClick={() => onAimFor(row.option.itemId, count)}
                              title={
                                full
                                  ? `Goals are full (${MAX_TARGET_ROWS} max)`
                                  : `${row.goal != null ? "Change the goal" : "Add a goal"}: ${count} crafts of ${row.option.label} (${
                                      count === CRAFT_DISCOUNT_MAX_COUNT ? "least GE per craft" : "best shiny odds"
                                    })`
                              }
                            >
                              {count}
                            </button>
                          ))}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </details>
  );
}
