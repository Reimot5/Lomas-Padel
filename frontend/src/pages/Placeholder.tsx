import EmptyState from "../components/EmptyState";
import PageHeader from "../components/PageHeader";

export default function Placeholder({ title, text, admin }: { title: string; text: string; admin?: boolean }) {
  return (
    <>
      <PageHeader title={title} />
      <EmptyState title={admin ? "En construcción" : "Todavía no hay información"}>{text}</EmptyState>
    </>
  );
}
