import portrait from './illustrator.webp';

/** Decorative only. Labels, progress and actions always have their own text. */
export function Artist() {
  return (
    <span class="artist" aria-hidden="true">
      <img src={portrait} width="480" height="384" alt="" draggable={false} />
      <svg viewBox="0 0 200 144" fill="none">
        <g stroke-linejoin="round" stroke-linecap="round">
          <path
            d="m22 17 3 10 10 3-10 3-3 10-3-10-10-3 10-3z"
            fill="#ffdc62"
            stroke="#532812"
            stroke-width="1.6"
          />
          <path
            d="m181 76 2 7 7 2-7 2-2 7-2-7-7-2 7-2z"
            fill="#fff"
            stroke="#532812"
            stroke-width="1.4"
          />
          <path d="m186 24-9 11m-7-23-3 15m28 14-12 3" stroke="#fff" stroke-width="5" />
          <path d="m186 24-9 11m-7-23-3 15m28 14-12 3" stroke="#ff6915" stroke-width="3" />
          <path d="m10 105 2 5 5 2-5 2-2 5-2-5-5-2 5-2z" fill="#fff" />
        </g>
      </svg>
    </span>
  );
}

/** A comic panel border under the quota. Its marks do not encode progress. */
export function SpeedLines() {
  return (
    <svg class="speed-lines" viewBox="0 0 400 26" preserveAspectRatio="none" aria-hidden="true">
      <path fill="#ff9326" d="M0 6h72L25 9h86l-45 5h113l-71 6h24l-9 6H0z" />
      <path fill="#ffcf39" d="M0 10h37L0 14zm0 9h97L0 24z" />
      <path fill="#ffb41b" d="m400 0-78 9h49l-99 6h45l-67 5h43l-84 6h191z" />
      <path fill="#fff" d="M400 12h-25l25-4zm0 7h-88l88-5z" />
      <path fill="#ff8495" d="m151 26 9-10h6l-9 10zm12 0 9-10h6l-9 10z" />
      <path fill="#ffd764" d="m175 26 9-10h6l-9 10z" />
    </svg>
  );
}
