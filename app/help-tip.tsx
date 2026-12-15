"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";

import styles from "./help-tip.module.css";

/**
 * A "?" after a control's name that shows what the control does and why you'd
 * use it: on click or tap (an info-disclosure, which closes on a click
 * elsewhere), and while a mouse is over it. `more` links to the part of How it
 * works that explains the game reason in full.
 */
export default function HelpTip({ label, more, children }: { label: string; more?: string; children: ReactNode }) {
  const [pinned, setPinned] = useState(false);
  const [hovered, setHovered] = useState(false);
  return (
    <details
      className={`info-disclosure ${styles.helpTip}`}
      open={pinned || hovered}
      onToggle={(event) => {
        // Closed from outside (a click elsewhere, Escape).
        if (!event.currentTarget.open) {
          setPinned(false);
          setHovered(false);
        }
      }}
      onPointerEnter={(event) => event.pointerType === "mouse" && setHovered(true)}
      onPointerLeave={(event) => event.pointerType === "mouse" && setHovered(false)}
    >
      <summary
        className={styles.helpTipButton}
        aria-label={`About ${label}`}
        onClick={(event) => {
          event.preventDefault();
          setPinned((value) => !value);
        }}
      >
        ?
      </summary>
      <p className="muted">
        {children}
        {more && (
          <>
            {" "}
            <Link href={more} className={styles.helpTipMore}>
              Why?
            </Link>
          </>
        )}
      </p>
    </details>
  );
}
