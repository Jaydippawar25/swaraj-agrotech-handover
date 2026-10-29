import { notFound } from "next/navigation";
import { WorkspaceProvider } from "@/components/workspace/WorkspaceProvider";
import { StyleguideContent } from "./StyleguideContent";

/**
 * Development-only styleguide (M5.1b, I-28).
 *
 * This is a server component: in a production build it calls `notFound()`, so
 * the route answers 404 and the page is never shipped to users. In development
 * it renders normally. It is also absent from every navigation config — the
 * dead-link/no-styleguide assertions in tests/m51b.workspaces.test.ts enforce that.
 *
 * The gallery demos `TopBar`, which reads the workspace context, so the provider
 * is supplied here. `/styleguide` sits outside the `(workspace)` route group and
 * therefore does not get the shell's provider.
 */
export default function StyleguidePage() {
  if (process.env.NODE_ENV === "production") {
    notFound();
  }

  return (
    <WorkspaceProvider>
      <StyleguideContent />
    </WorkspaceProvider>
  );
}
