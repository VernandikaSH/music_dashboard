import type { Viewport } from "next";

// The recap fills the whole phone screen, behind the notch and home bar too;
// the slides keep their content clear of them with env(safe-area-inset-*).
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#1a1f1e",
};

export default function RecapLayout({ children }: LayoutProps<"/recap">) {
  return children;
}
