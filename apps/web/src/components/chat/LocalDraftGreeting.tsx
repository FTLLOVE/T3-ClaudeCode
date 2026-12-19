import { useLocalGreetingName } from "../../localCustom";
import { useIsZhLocale } from "../../localCustomI18n";
import localAppIcon from "../../assets/local-custom-icon.svg";

export function LocalDraftGreeting() {
  const [name] = useLocalGreetingName();
  const isZh = useIsZhLocale();
  const hour = new Date().getHours();
  const greeting = isZh
    ? hour < 12
      ? "上午好"
      : hour < 18
        ? "下午好"
        : "晚上好"
    : hour < 12
      ? "Good morning"
      : hour < 18
        ? "Good afternoon"
        : "Good evening";
  const trimmedName = name.trim();

  return (
    <h1
      data-local-draft-greeting
      className="mb-4 flex min-w-0 items-center justify-center gap-3 px-2 text-center font-normal font-serif text-3xl text-foreground tracking-tight sm:text-4xl [@media(max-height:26rem)]:mb-2"
    >
      <img src={localAppIcon} alt="" className="size-9 shrink-0 sm:size-10" />
      <span className="min-w-0 break-words">
        {trimmedName
          ? isZh
            ? `${greeting}，${trimmedName}`
            : `${greeting}, ${trimmedName}`
          : greeting}
      </span>
    </h1>
  );
}
