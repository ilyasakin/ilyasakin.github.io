import type { IBlogPost } from "../types/blog";

const descriptions: Record<string, string> = {
  "8-hard-earned-lessons-on-real-world-performance-optimization":
    "Eight lessons from tuning JavaScript applications, including how to measure improvements, track memory use, and recognize costly micro-optimizations.",
  "maximizing-impact-the-strategic-advantages-of-feature-phasing":
    "See how to split a feature into smaller releases, decide what to ship first, and give developers and QA teams room to improve each phase.",
  "how-to-keep-your-motivation-high-as-a-software-developer":
    "How feedback, a break from routine, and time for work you enjoy can help you stay motivated as a software developer.",
  "i-switched-to-neovim-entirely-here-is-why":
    "Why I moved from VS Code and IntelliJ to Neovim, and how Vim motions, startup speed, and a custom configuration changed my daily workflow.",
  "the-benefits-and-drawbacks-of-using-typescript-over-javascript":
    "A practical look at TypeScript’s impact on refactoring and code readability, where type annotations add noise, and what happens at runtime.",
  "3-random-javascript-tips-you-should-apply-in-your-project":
    "Three ways to simplify a JavaScript codebase by keeping state small, wrapping external libraries, and giving helper functions a clear home.",
  "4-non-obvious-things-to-do-when-starting-a-project":
    "Set up logging, coding standards, code reviews, and boundaries around third-party libraries before a new project grows harder to change.",
  "generic-loading-service-solution-for-vue-3":
    "Build a reusable loading service in Vue 3 and see how to use it across components to manage loading states consistently.",
  "5-useful-vscode-extensions-to-use-in-2022":
    "Five VS Code extensions for inspecting dependencies, running Jest tests, converting template strings, spotting errors, and working with SQL.",
  "node-red-is-bad-for-your-enterprise-grade-services":
    "What I learned using Node-RED for microservices, from debugging flows and reviewing changes to merging branches on a growing team.",
};

export function describePost(post: IBlogPost) {
  const preview = post.preview.replace(/\s+/g, " ").trim();
  return (
    descriptions[post.slug] ??
    (preview.length > 160
      ? preview.slice(0, 157).replace(/\s+\S*$/, "") + "…"
      : preview || post.title)
  );
}
