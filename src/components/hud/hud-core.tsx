export function HudCore({
  alert,
  label,
}: {
  alert: boolean;
  label: string;
}) {
  const stroke = alert ? "#ff4d5e" : "#ffbe5a";
  const amber = alert ? "#ff7a3d" : "#ffb43d";

  return (
    <div className="hud-core core">
      <div className="hud-ring" aria-hidden="true">
        <svg viewBox="0 0 320 320">
          <circle cx="160" cy="160" r="148" fill="none" stroke={stroke} strokeOpacity="0.18" />
          <g className="hud-ring-spin">
            <circle
              cx="160"
              cy="160"
              r="138"
              fill="none"
              stroke={stroke}
              strokeWidth="1.4"
              strokeDasharray="2 7"
              opacity="0.7"
            />
          </g>
          <g className="hud-ring-spin-rev">
            <circle
              cx="160"
              cy="160"
              r="118"
              fill="none"
              stroke={stroke}
              strokeWidth="10"
              strokeDasharray="46 18 22 30 70 24"
              opacity="0.35"
            />
          </g>
          <circle
            cx="160"
            cy="160"
            r="102"
            fill="none"
            stroke={amber}
            strokeWidth="5"
            strokeDasharray="70 240"
            strokeLinecap="round"
            opacity="0.9"
          />
          <g className="hud-ring-sweep">
            <path
              d="M160 58 A102 102 0 0 1 248 118"
              fill="none"
              stroke="#bff5ff"
              strokeWidth="3"
              opacity="0.7"
            />
          </g>
          <circle cx="160" cy="160" r="86" fill="rgba(3,20,35,0.72)" stroke={stroke} strokeOpacity="0.45" />
        </svg>
      </div>
      <div className="hud-core-title">
        <strong>K.I.B.O.</strong>
        <span>{label}</span>
      </div>
    </div>
  );
}
