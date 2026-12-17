import { ImageResponse } from "next/og";

export const OG_IMAGE_SIZE = {
  width: 1200,
  height: 630,
};

export const OG_IMAGE_ALT =
  "RxCross — Official FDA & ANVISA drug label cross-reference";

export const OG_IMAGE_CONTENT_TYPE = "image/png";

const FEATURE_TAGS = [
  "Direct mentions",
  "Pharmacologic class",
  "Shared risks",
];

export function createSocialImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          backgroundColor: "#F7F9F8",
          padding: "36px",
          fontFamily: "sans-serif",
        }}
      >
        <div
          style={{
            width: "100%",
            height: "100%",
            display: "flex",
            flexDirection: "column",
            backgroundColor: "#FFFFFF",
            border: "1.5px solid #D8E0DD",
            borderRadius: "20px",
            overflow: "hidden",
          }}
        >
          {/* Top clinical accent bar */}
          <div
            style={{
              width: "100%",
              height: "8px",
              display: "flex",
              backgroundColor: "#0F5C52",
            }}
          />

          {/* Main content area */}
          <div
            style={{
              flex: 1,
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
              padding: "52px 64px 48px 64px",
            }}
          >
            {/* Top row: jurisdiction pill */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "10px",
                  backgroundColor: "#E6F2F0",
                  border: "1px solid #C2DCD7",
                  borderRadius: "999px",
                  padding: "10px 20px",
                  color: "#0F5C52",
                  fontSize: "20px",
                  fontWeight: 600,
                  letterSpacing: "0.04em",
                }}
              >
                <div
                  style={{
                    width: "8px",
                    height: "8px",
                    borderRadius: "999px",
                    backgroundColor: "#0F5C52",
                    display: "flex",
                  }}
                />
                <span>US (FDA) · BR (ANVISA)</span>
              </div>
            </div>

            {/* Center: brand mark, wordmark & subtitle */}
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "24px",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "24px",
                }}
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 40 40"
                  width="76"
                  height="76"
                  fill="none"
                >
                  <rect x="2" y="2" width="36" height="36" rx="9" fill="#114B44" />
                  <rect
                    x="8"
                    y="16.5"
                    width="24"
                    height="7"
                    rx="3.5"
                    fill="#F4F7F6"
                    transform="rotate(-45 20 20)"
                  />
                  <rect
                    x="8"
                    y="16.5"
                    width="24"
                    height="7"
                    rx="3.5"
                    fill="#A7D3C9"
                    transform="rotate(45 20 20)"
                  />
                  <rect
                    x="16.5"
                    y="16.5"
                    width="7"
                    height="7"
                    fill="#E9A942"
                    transform="rotate(45 20 20)"
                  />
                </svg>

                <span
                  style={{
                    fontSize: "88px",
                    fontWeight: 700,
                    color: "#142220",
                    letterSpacing: "-0.03em",
                    lineHeight: 1,
                  }}
                >
                  RxCross
                </span>
              </div>

              <div
                style={{
                  fontSize: "32px",
                  fontWeight: 400,
                  color: "#4E615E",
                  lineHeight: 1.35,
                  maxWidth: "920px",
                }}
              >
                Cross-reference active ingredients across official drug labels.
              </div>
            </div>

            {/* Bottom row: hairline divider & subtle capability tags */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "16px",
                borderTop: "1px solid #D8E0DD",
                paddingTop: "28px",
              }}
            >
              {FEATURE_TAGS.map((tag, index) => (
                <div
                  key={tag}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "16px",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      backgroundColor: "#F7F9F8",
                      border: "1px solid #D8E0DD",
                      borderRadius: "8px",
                      padding: "8px 18px",
                      fontSize: "21px",
                      fontWeight: 500,
                      color: "#142220",
                    }}
                  >
                    {tag}
                  </div>
                  {index < FEATURE_TAGS.length - 1 ? (
                    <div
                      style={{
                        width: "5px",
                        height: "5px",
                        borderRadius: "999px",
                        backgroundColor: "#9EB0AA",
                        display: "flex",
                      }}
                    />
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    ),
    {
      ...OG_IMAGE_SIZE,
    }
  );
}
