/**
 * Willow thin-line icons — re-exports Soft Wellness shared set
 * so Patient Chat and Soft Platform stay visually identical.
 */
export {
  SoftIcon as Icon,
  IconLeaf,
  IconChat,
  IconCalendar,
  IconIdCard,
  IconCareTeam,
  IconDocument,
  IconBilling,
  IconSettings,
  IconLogout,
  IconSun,
  IconHeart,
  IconDroplet,
  IconStethoscope,
  IconFlask,
  IconWalk,
  IconLock,
  IconInfo,
  IconClose,
  IconEdit,
  IconUser,
  IconPin,
  IconShield,
  IconGlobe,
  IconCheck,
  IconCake,
  IconPill,
  SoftIconBadge,
} from "../platform/SoftNavIcons";

import { IconDroplet, IconHeart, IconLeaf, IconSun, IconWalk } from "../platform/SoftNavIcons";

export type TipIconKind = "droplet" | "sun" | "heart" | "leaf" | "walk";

export function TipIcon({ kind, size = 18 }: { kind: TipIconKind; size?: number }) {
  switch (kind) {
    case "sun":
      return <IconSun size={size} />;
    case "heart":
      return <IconHeart size={size} />;
    case "leaf":
      return <IconLeaf size={size} />;
    case "walk":
      return <IconWalk size={size} />;
    default:
      return <IconDroplet size={size} />;
  }
}
