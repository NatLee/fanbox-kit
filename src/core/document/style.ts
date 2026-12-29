/** Embedded in each saved page so it can be read without the extension. */
export const PAGE_STYLE = `
:root {
  color-scheme: light dark;
  --paper: #fffcf7; --ink: #382419; --muted: #725a49;
  --link: #a03e08; --line: #efddc8; --tint: #ffead6;
}
@media (prefers-color-scheme: dark) {
  :root {
    --paper: #211914; --ink: #fff4df; --muted: #d6bdab;
    --link: #ffb15b; --line: #523e30; --tint: #56331c;
  }
}
body {
  margin: 1.5rem auto 4rem; padding: 0 clamp(1rem, 5vw, 3rem); max-width: 44rem;
  color: var(--ink); background: var(--paper); overflow-wrap: anywhere;
  font: 1rem/1.7 system-ui, sans-serif;
}
a { color: var(--link); text-underline-offset: .2em; }
a:focus-visible { outline: 3px solid var(--link); outline-offset: 2px; }
a[rel="noopener noreferrer"]::after { content: " ↗"; font-size: .9em; }
header { padding: 1.7rem 0; border-bottom: 1px solid var(--line); color: var(--muted); }
h1, h2 { color: var(--ink); line-height: 1.35; text-wrap: balance; }
h1 { font-size: clamp(1.65rem, 5vw, 2.25rem); letter-spacing: -.02em; margin: 0 0 .5rem; }
h2 { margin: 1.7em 0 .5em; font-size: 1.35em; }
main { margin: 2rem 0; font-size: 1.08rem; line-height: 1.85; }
p { min-height: 1.7em; margin: 0; }
small { color: var(--muted); }
img { max-width: 100%; height: auto; vertical-align: middle; margin: .45em 0; border-radius: .5rem; }
audio, video { display: block; width: 100%; margin-top: .75em; }
video { max-height: 80vh; }
ul { padding: 0; list-style: none; }
ul ul { padding-left: 1em; border-left: 2px solid var(--line); }
ul li { margin: 1em 0; }
`;

export const READER_STYLE = `
nav {
  display: grid; grid-template-columns: 1fr auto 1fr; align-items: center;
  font-size: .9rem; font-weight: 650; font-variant-numeric: tabular-nums;
}
nav a { padding: .65rem .8rem; border-radius: .75rem; text-decoration: none; }
nav a:first-child { justify-self: start; }
nav a:last-child { justify-self: end; }
nav a:hover, ol a:hover { background: var(--tint); }
nav a:nth-child(2) { color: #402313; background: #ffbd31; text-align: center; }
nav a:nth-child(2):hover { background: #ffd35c; }
main + nav { padding: 1.5rem 0; border-top: 1px solid var(--line); }
#contents { display: none; padding: 1rem 0; }
#contents:target { display: block; }
#contents > a { float: right; }
#contents h2 { margin: 0; }
ol { padding-left: 2.5rem; }
ol li { border-bottom: 1px solid var(--line); }
ol li::marker { color: var(--muted); font-variant-numeric: tabular-nums; }
ol a { display: block; padding: .65rem; text-decoration: none; font-weight: 600; }
ol small { display: block; font-weight: 400; }
@media (max-width: 26rem) {
  nav { font-size: .82rem; }
  nav a { padding: .65rem .3rem; }
}
@media print { nav, #contents:target { display: none; } }
`;
