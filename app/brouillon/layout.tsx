/**
 * « Enregistrer mon hommage »: the guest Builder's own next step, so the
 * same graphic identity (UX-D1, `styles/tokens/builder.css`).
 */
export default function DurableSaveLayout({ children }: { children: React.ReactNode }) {
  return (
    <div data-heritage-builder="" style={{ display: "contents" }}>
      {children}
    </div>
  );
}
