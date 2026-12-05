import { exigirPerfil } from "@/lib/auth/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";
import { FormularioProposta } from "./formulario";

export default async function PaginaNovaProposta() {
  await exigirPerfil("entrevistador", "gestao");
  const supabase = await criarClienteServidor();
  const { data: operadoras } = await supabase.from("operadora").select("id, nome").eq("ativa", true).order("nome");
  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Nova proposta</h1>
        <p className="text-muted-foreground">Cadastro manual de proposta e beneficiários. Todos entram em &quot;Aguardando contato&quot;.</p>
      </div>
      <FormularioProposta operadoras={operadoras ?? []} />
    </div>
  );
}
