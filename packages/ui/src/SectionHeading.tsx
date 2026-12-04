import type { ReactNode } from "react";

export interface SectionHeadingProps {
  /** A short label above the title. Omit it unless it adds information the title doesn't. */
  readonly eyebrow?: string;
  readonly title: string;
  readonly action?: ReactNode;
  /** An id for the heading, so a form or region can be labelled by it. */
  readonly titleId?: string;
}

export function SectionHeading({ eyebrow, title, action, titleId }: SectionHeadingProps) {
  return (
    <div className="luxe-section-heading">
      <div>
        {eyebrow ? <span className="luxe-kicker">{eyebrow}</span> : null}
        <h2 id={titleId}>{title}</h2>
      </div>
      {action ? <div>{action}</div> : null}
    </div>
  );
}
