import { Medium, Github, Linkedin } from "../icons";
import MailButton from "./mail-button";
import style from "./hero.module.scss";

const profiles = [
  { label: "GitHub", href: "https://github.com/ilyasakin", Icon: Github },
  {
    label: "LinkedIn",
    href: "https://www.linkedin.com/in/ilyasakin",
    Icon: Linkedin,
  },
  { label: "Medium", href: "https://ilyasakin.medium.com", Icon: Medium },
];

export default function Hero() {
  return (
    <div className={style.hero__container}>
      <h1 className={style.hero__title}>
        Hi, I&apos;m <span className={style.name}>İlyas Akın</span>,{" "}
        <span className={style.role}>a software architect.</span>
      </h1>

      <p className={style.hero__subtitle}>
        Crafting code at Kuika Software
        <span className={style.hero__caret} aria-hidden="true">
          _
        </span>
      </p>

      <div className={style.hero__links}>
        {profiles.map(({ label, href, Icon }) => (
          <a
            key={label}
            href={href}
            className={style.hero__link}
            target="_blank"
            rel="me noopener noreferrer"
          >
            <Icon aria-hidden="true" />
            <span>{label}</span>
          </a>
        ))}
        <MailButton />
      </div>
    </div>
  );
}
