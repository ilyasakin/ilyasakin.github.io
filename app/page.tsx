import HomePage from "./home-page";
import { author, jsonLd, pageMetadata, profile } from "../utils/seo";

export const metadata = pageMetadata(
  "/",
  "İlyas Akın | Software Architect",
  "İlyas Akın is a software architect at Kuika Software. Read his articles on web performance, TypeScript, JavaScript, and software development.",
);

export default function Page() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: jsonLd({
            "@graph": [
              {
                "@type": "WebSite",
                name: author,
                url: profile.url,
                "@id": profile.url + "#website",
                inLanguage: "en",
              },
              {
                "@type": "ProfilePage",
                url: profile.url,
                name: author,
                mainEntity: profile,
                isPartOf: { "@id": profile.url + "#website" },
              },
            ],
          }),
        }}
      />
      <HomePage />
    </>
  );
}
