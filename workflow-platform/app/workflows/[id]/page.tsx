import Editor from "@/components/editor/Editor";

export default async function WorkflowPage({ params }: { params: Promise<{ id: string }> }) {
  return <Editor id={(await params).id} />;
}
