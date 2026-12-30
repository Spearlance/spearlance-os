const paths = {
  Home: "M3 10 12 3l9 7v10H15v-7H9v7H3Z",
  Results: "M3 4v16h18M7 14l5-5 3 3 6-7M16 5h5v5",
  Reporting: "M5 4H3v17h18V4h-2M8 2h8v5H8zM7 12l2 2 4-4m1 4h3M7 18h10",
  Questions: "M20 16a3 3 0 0 1-3 3H9l-6 3V6a3 3 0 0 1 3-3h11a3 3 0 0 1 3 3ZM9 9a3 3 0 1 1 4 2.8q-1 .3-1 1M12 15.5v.1",
  Authority: "M15 5a3 3 0 1 0-6 0 3 3 0 1 0 6 0ZM8 18a3 3 0 1 0-6 0 3 3 0 1 0 6 0ZM22 18a3 3 0 1 0-6 0 3 3 0 1 0 6 0ZM10 8l-4 7m8-7 4 7M8 18h8",
  Experts: "M13 8a4 4 0 1 0-8 0 4 4 0 1 0 8 0ZM2 20c0-8 14-8 14 0M17 5c4 1 4 6 0 7M18 15q4 1 4 5",
  Arrow: "M3 12h17m-7-7 7 7-7 7",
  Open: "M5 19 19 5M6 5h13v13",
  Calendar: "M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2Zm2-3v6m10-6v6M3 11h18",
  Map: "M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0ZM15 10a3 3 0 1 0-6 0 3 3 0 1 0 6 0Z",
  Check: "M4 12l5 5 11-11",
  Close: "M5 5l14 14M19 5 5 19",
  Next: "m9 5 7 7-7 7",
};

export function Mark({ name, size = 18 }: { name: keyof typeof paths; size?: number }) {
  return <svg aria-hidden width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8"><path d={paths[name]} /></svg>;
}

export function Logo() {
  return <span className="ppt-logo">
    <svg aria-hidden width="37" height="36" viewBox="0 0 37 36" fill="none" strokeWidth="4.7" strokeLinecap="round">
      <path d="M3 20v-4m8 11V9m8 24V3" stroke="var(--sl-accent)" />
      <path d="M27 25V11m7 9v-4" stroke="#22b873" />
    </svg>Pulse
  </span>;
}

export function Envelope() {
  return <svg className="ppt-letter" aria-hidden width="100" height="82" viewBox="0 0 100 82" fill="none">
    <g transform="rotate(11 50 42)" stroke="#36285f" strokeLinejoin="round" strokeWidth="1.7">
      <path d="M24 34 50 10q3-2 6 0l26 24v31H24Z" fill="#a99ae6" />
      <rect x="32" y="17" width="41" height="46" rx="4" fill="#fff" />
      <path d="M40 26h15m-15 6h25m-25 6h20" strokeLinecap="round" stroke="#9982d2" />
      <path d="M24 34 53 53 82 34v30q0 4-4 4H28q-4 0-4-4Z" fill="#d3c6ff" />
      <path d="M25 66 50 47q3-2 6 0l25 19" fill="#e4deff" />
      <path d="M14 29 8 27m11-5-4-6m64-6 3-5M85 16l6-3" strokeLinecap="round" />
    </g>
  </svg>;
}
