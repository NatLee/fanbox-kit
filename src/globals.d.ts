/** Replaced at build time with the browser family the bundle is made for. */
declare const BUILD_TARGET: 'chrome' | 'firefox';

/** Stylesheets are bundled as plain text and placed inside the shadow root. */
declare module '*.css' {
  const text: string;
  export default text;
}

/** WebP artwork is bundled as a data URL. */
declare module '*.webp' {
  const url: string;
  export default url;
}
