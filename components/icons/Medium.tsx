import type { SVGProps } from "react";
export default function Medium(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      width="1em"
      height="1em"
      {...props}
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="currentColor"
    >
      <ellipse cx="7" cy="12" rx="7" ry="7.2" />
      <ellipse cx="18" cy="12" rx="3.4" ry="6.8" />
      <ellipse cx="23" cy="12" rx="1" ry="6.2" />
    </svg>
  );
}
