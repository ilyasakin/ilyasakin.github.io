import type { SVGProps } from "react";
export default function Linkedin(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      width="1em"
      height="1em"
      {...props}
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="currentColor"
    >
      <circle cx="4.4" cy="4.5" r="2.45" />
      <path d="M2.3 9h4.2v13H2.3zm7 0h4v1.8h.06c.56-1.06 1.94-2.18 4-2.18 4.27 0 5.04 2.72 5.04 6.27V22h-4.2v-6.3c0-1.5-.03-3.45-2.12-3.45-2.12 0-2.55 1.64-2.55 3.34V22H9.3z" />
    </svg>
  );
}
