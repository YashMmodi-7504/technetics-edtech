/** Viewports used by the responsive browser regression tests. `layout` is what the page must render. */
export interface ViewportCase {
  name: string;
  width: number;
  height: number;
  layout: "single-column" | "two-column";
}

export const VIEWPORTS: readonly ViewportCase[] = [
  { name: "phone 375", width: 375, height: 812, layout: "single-column" },
  { name: "phone 390", width: 390, height: 844, layout: "single-column" },
  { name: "phone 414", width: 414, height: 896, layout: "single-column" },
  { name: "tablet 768", width: 768, height: 1024, layout: "single-column" },
  { name: "laptop 1366", width: 1366, height: 768, layout: "two-column" },
  { name: "desktop 1920", width: 1920, height: 1080, layout: "two-column" },
];
