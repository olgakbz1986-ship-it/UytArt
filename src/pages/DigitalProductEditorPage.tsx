import { useParams, useNavigate } from "react-router-dom";
import { DigitalProductWizard } from "../components/DigitalProductWizard";

export function DigitalProductEditorPage() {
  const { id } = useParams<{ id?: string }>();
  const navigate = useNavigate();
  return (
    <DigitalProductWizard
      open={true}
      editId={id || null}
      onClose={() => navigate("/seller/dashboard")}
    />
  );
}
