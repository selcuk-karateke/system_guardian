import { ImageResponse } from "next/og";

export const runtime = "edge";
export const alt = "K.I.B.O.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: 72,
          background: "linear-gradient(135deg, #050508 0%, #12100c 48%, #050508 100%)",
          color: "#fff5e1",
          fontFamily: "ui-sans-serif, system-ui, sans-serif",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 20,
          }}
        >
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: 14,
              border: "2px solid #ffbe5a",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <div
              style={{
                width: 18,
                height: 18,
                borderRadius: 999,
                background: "#ffbe5a",
              }}
            />
          </div>
          <div style={{ fontSize: 28, color: "rgba(230,235,255,0.62)", letterSpacing: 2 }}>
            KONTROLL-INTELLIGENZ
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ fontSize: 64, fontWeight: 500, lineHeight: 1.05, letterSpacing: -2 }}>
            K.I.B.O.
          </div>
          <div style={{ fontSize: 28, color: "rgba(230,235,255,0.62)", maxWidth: 780 }}>
            Betrieb und Observability
          </div>
        </div>
        <div style={{ display: "flex", gap: 12, color: "#ffbe5a", fontSize: 22 }}>
          <span>#ffbe5a</span>
          <span style={{ color: "rgba(230,235,255,0.38)" }}>·</span>
          <span style={{ color: "#fbbf24" }}>#fbbf24</span>
        </div>
      </div>
    ),
    { ...size },
  );
}
