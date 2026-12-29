/** A small print in the creator header. The artwork stays out of the reading order. */
export function Coast() {
  return (
    <svg class="coast" viewBox="0 0 400 118" preserveAspectRatio="xMaxYMax meet" aria-hidden="true">
      {/* Sky and the lights over the headland. */}
      <g class="day">
        <circle cx="292" cy="54" r="29" fill="#ff8968" />
        <path
          d="M218 48h65l-10-2h-8q-8-8-16-3-8-11-20 2zm92-24h55l-12-2q-7-7-15-4-6-6-17 3z"
          fill="#fff9ea"
        />
        <path
          d="M244 30q5-1 7 3 1-5 7-6m-34 14q4 0 6 3 0-4 5-5m75 3q3 0 5 2 1-3 4-4"
          fill="none"
          stroke="#214c58"
          stroke-width="1.6"
          stroke-linecap="round"
        />
      </g>
      <g class="night" fill="#ffe6a9">
        <path d="M295 15a21 21 0 1 0 16 30 18 18 0 0 1-16-30" />
        <path d="m326 13 1 4 4 1-4 1-1 4-1-4-4-1 4-1zm-83 16 1 3 3 1-3 1-1 3-1-3-3-1 3-1z" />
        <circle cx="262" cy="17" r="1.2" />
        <circle cx="215" cy="47" r="1" />
        <circle cx="385" cy="23" r="1.4" />
        <circle cx="319" cy="50" r="1" />
        <circle cx="194" cy="21" r="1" />
        <path d="m348 40-110 4 6 26 104-27" opacity=".11" />
      </g>
      {/* Distant ridges. */}
      <path
        fill="var(--ridge)"
        d="M96 102 148 91l30-1 44-19 11 1 19-8 7 2 8-3 20 6 28-15 6 2 19-6 12 3 25-11 23 5v69H96z"
      />
      <path
        fill="var(--hill)"
        d="M79 108 129 98l30 1 41-13 15 1 28-10 13-1 22 5 27-8 11-6 15 2 20-9 23 5 26-16v69H79z"
      />
      <path fill="var(--water)" d="M0 112q42-16 92-13t105-10l69-5 134-1v35H0z" />
      <path
        d="M145 100h44m-29 5h51m-9-11h17m-25 4h6m82-8h12m-4 5h17m-83 12h31m-47 5h14m-128-6h34"
        fill="none"
        stroke="var(--foam)"
        stroke-width="1.3"
        stroke-linecap="round"
      />
      <path fill="var(--foam)" d="M242 83h28l-6 1h-26zm-9 3h35l-17 2h-23zm12 5h21l-24 1z" />
      {/* The lighthouse, keeper's cottage and trees. */}
      <g stroke="#173d4b" stroke-linejoin="round" stroke-width="1.25">
        <path fill="#fff4d9" d="m339 48-5 31h24l-5-31z" />
        <path fill="#ec6646" d="M337 60h18l1 6h-20z" stroke="none" />
        <path fill="#1d4951" d="M337 45h18v4h-18z" />
        <path fill="#ffce6d" d="M340 38h12v7h-12z" />
        <path fill="#ee6646" d="m337 38 9-7 9 7z" />
        <path d="M346 28v3m0 7v7m-10-3v4h20v-4m-10 10v3" fill="none" stroke-linecap="round" />
        <path fill="#fff4d9" d="M315 71h25v10h-25z" />
        <path fill="#f97752" d="m310 72 8-8h17l9 8z" />
        <path d="M321 76h1m4 0h1m5 2v-3h2v3" stroke-width="2" />
      </g>
      <path
        fill="var(--pines)"
        d="m357 78 7-15h-3l6-13 6 13h-3l6 13 5-10h-4l8-19 8 19h-4l9 12zm-56 4 5-11h-2l5-9 4 9h-2l5 11z"
      />
      <path fill="var(--grass)" d="m260 96 28-11 28-9 17 1 22-6 12 1 24-9 9-1v56H254z" />
      <path
        fill="var(--cliff)"
        d="m245 102 26-9 10-5 16-1 8-5 27 2 16-5 11 2 41-10v47H279l-9-8 12-4z"
      />
      <path fill="var(--water)" d="m222 102 69-1 28 4 36 1 45-4v16H221z" />
      <path
        fill="var(--cliff)"
        d="m167 118 30-4 12 2 26-6 16 1 17 7zm92-12 12-4 29-1 8 4zm35 12 26-6 36-1 14-6 30-4v17z"
      />
      <path
        d="M226 103h29m-15 3h8m38 4h31m-40 4h14m26-7h19"
        stroke="var(--foam)"
        stroke-width="1.2"
        fill="none"
        stroke-linecap="round"
      />
      <path fill="var(--pines)" d="m341 118 20-8 10 2 13-8 16-3v17z" />
    </svg>
  );
}

/** Low waves along the bottom of the quota meter. */
export function Tide() {
  return (
    <svg class="tide" viewBox="0 0 400 28" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 16q48-15 128 0T275 13Q342 1 400 10v18H0" fill="#3aabab" opacity=".52" />
      <path d="M0 22q76-15 160-2t144-4q46-14 96 0v12H0" fill="#62c9b6" opacity=".64" />
      <path d="M0 26q83-12 140-3t166-1q45-7 94-3v9H0" fill="#86dfc7" />
    </svg>
  );
}
