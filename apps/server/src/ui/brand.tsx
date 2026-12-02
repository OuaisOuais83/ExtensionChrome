// The HopBrief mark « hop-h » (plan 07-02, UI-SPEC Brand, D98): a tile, two stems and one arc.
// Colours come from the stylesheet tokens (07-04); no fill or stroke attribute is written here,
// and the mark is decorative (the wordmark beside it carries the name).

export function BrandMark(props: { size?: number }) {
  const size = props.size ?? 24;
  return (
    <svg
      class="brand-mark"
      viewBox="0 0 32 32"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
    >
      <rect class="brand-tile" width="32" height="32" rx="9" />
      <rect class="brand-ink" x="7" y="7.5" width="3.5" height="17" rx="1.75" />
      <rect
        class="brand-ink"
        x="21.5"
        y="12"
        width="3.5"
        height="12.5"
        rx="1.75"
      />
      <path class="brand-stroke" d="M10.5 16.5C13 9 19 8 23.25 12" />
    </svg>
  );
}
