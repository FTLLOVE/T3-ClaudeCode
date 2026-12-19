import { createFileRoute, redirect } from "@tanstack/react-router";

import { VoiceSettingsPanel } from "../components/settings/VoiceSettingsPanel";
import { LOCAL_CUSTOM_DESKTOP } from "../localCustom";

export const Route = createFileRoute("/_chat/settings/voice")({
  beforeLoad: () => {
    if (LOCAL_CUSTOM_DESKTOP) throw redirect({ to: "/settings/appearance", replace: true });
  },
  component: VoiceSettingsPanel,
});
