import { CalmLoader } from "../../components/ui/CalmLoader";

/** One Still Water overlay for every Next.js route transition. */
export default function Loading() {
  return <CalmLoader overlay label="Loading…" />;
}
