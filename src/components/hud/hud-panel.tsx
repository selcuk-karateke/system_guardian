import type { ReactNode } from "react";

export function HudPanel({
  title,
  right,
  className = "",
  children,
}: {
  title: string;
  right?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={`hud-panel ${className}`.trim()}>
      <span className="hud-corner tl" />
      <span className="hud-corner tr" />
      <span className="hud-corner bl" />
      <span className="hud-corner br" />
      <header className="hud-panel-head">
        <h2>{title}</h2>
        {right}
      </header>
      <div className="hud-panel-body">{children}</div>
    </section>
  );
}
