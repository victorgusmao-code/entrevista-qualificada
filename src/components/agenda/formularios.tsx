"use client";

import { useState } from "react";
import { FormularioAcao } from "@/components/formulario-acao";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { agendar, cancelar, dispensar, reenviarConvite, registrarTentativa, remarcar } from "@/app/(interno)/agenda/actions";

type Opcao = { id: string; nome: string };

function Campo({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Label className="flex flex-col gap-1.5 font-normal">
      <span className="font-medium">{label}</span>
      {children}
    </Label>
  );
}

export function FormAgendar({
  beneficiarioId,
  pendentes,
  entrevistadores,
  dataInicial,
}: {
  beneficiarioId?: string;
  pendentes?: { id: string; rotulo: string }[];
  entrevistadores?: Opcao[];
  dataInicial?: string;
}) {
  const [canal, setCanal] = useState("video");
  // A lista mostra "Nome — CPF"; o id escolhido vai num campo oculto (o mesmo CPF pode estar em mais de uma proposta)
  const [escolhido, setEscolhido] = useState("");
  return (
    <FormularioAcao acao={agendar}>
      {(pendente) => (
        <>
          {beneficiarioId ? (
            <input type="hidden" name="beneficiario_id" value={beneficiarioId} />
          ) : (
            <Campo label="Beneficiário (nome ou CPF)">
              <input type="hidden" name="beneficiario_id" value={escolhido} />
              <Input
                name="beneficiario_busca"
                list="lista-pendentes"
                required
                autoComplete="off"
                onChange={(e) => setEscolhido(pendentes?.find((p) => p.rotulo === e.target.value)?.id ?? "")}
              />
              <datalist id="lista-pendentes">
                {pendentes?.map((p) => <option key={p.id} value={p.rotulo} />)}
              </datalist>
            </Campo>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Campo label="Canal">
              <Select name="canal" value={canal} onChange={(e) => setCanal(e.target.value)}>
                <option value="video">Vídeo (Meet)</option>
                <option value="ligacao">Ligação</option>
              </Select>
            </Campo>
            <Campo label="Data e hora">
              <Input name="data_hora" type="datetime-local" required defaultValue={dataInicial} />
            </Campo>
          </div>
          {canal === "video" && (
            <Campo label="Link da reunião">
              <Input name="link" type="url" placeholder="https://meet.google.com/..." required />
            </Campo>
          )}
          {entrevistadores && (
            <Campo label="Entrevistador">
              <Select name="entrevistador_id" defaultValue="">
                <option value="">Eu mesmo</option>
                {entrevistadores.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}
              </Select>
            </Campo>
          )}
          <p className="text-xs text-muted-foreground">
            O convite vai por WhatsApp (e por e-mail, se for vídeo) avisando que a entrevista será gravada.
          </p>
          <Button type="submit" disabled={pendente}>{pendente ? "Agendando..." : "Agendar e enviar convite"}</Button>
        </>
      )}
    </FormularioAcao>
  );
}

export function FormRemarcar({ entrevistaId, beneficiarioId, dataAtual, canal }: { entrevistaId: string; beneficiarioId: string; dataAtual: string; canal: string }) {
  return (
    <FormularioAcao acao={remarcar}>
      {(pendente) => (
        <>
          <input type="hidden" name="entrevista_id" value={entrevistaId} />
          <input type="hidden" name="beneficiario_id" value={beneficiarioId} />
          <Campo label="Nova data e hora">
            <Input name="data_hora" type="datetime-local" required defaultValue={dataAtual} />
          </Campo>
          {canal === "video" && (
            <Campo label="Novo link (opcional)">
              <Input name="link" type="url" placeholder="Manter o link atual" />
            </Campo>
          )}
          <Button type="submit" variant="outline" disabled={pendente}>{pendente ? "Remarcando..." : "Remarcar e reenviar convite"}</Button>
        </>
      )}
    </FormularioAcao>
  );
}

export function FormCancelar({ entrevistaId, beneficiarioId }: { entrevistaId: string; beneficiarioId: string }) {
  return (
    <FormularioAcao acao={cancelar}>
      {(pendente) => (
        <>
          <input type="hidden" name="entrevista_id" value={entrevistaId} />
          <input type="hidden" name="beneficiario_id" value={beneficiarioId} />
          <Campo label="O que aconteceu">
            <Select name="motivo" required defaultValue="">
              <option value="" disabled>Selecione</option>
              <option value="faltou">Beneficiário faltou</option>
              <option value="pediu_nova_data">Beneficiário pediu nova data</option>
              <option value="cancelada_equipe">Cancelado pela equipe</option>
            </Select>
          </Campo>
          <Campo label="Observação (opcional)">
            <Input name="observacao" />
          </Campo>
          <Button type="submit" variant="outline" disabled={pendente}>{pendente ? "Cancelando..." : "Cancelar agendamento"}</Button>
        </>
      )}
    </FormularioAcao>
  );
}

export function FormReenviar({ entrevistaId }: { entrevistaId: string }) {
  return (
    <FormularioAcao acao={reenviarConvite}>
      {(pendente) => (
        <>
          <input type="hidden" name="entrevista_id" value={entrevistaId} />
          <Button type="submit" variant="ghost" size="sm" disabled={pendente}>Reenviar convite</Button>
        </>
      )}
    </FormularioAcao>
  );
}

export function FormTentativa({ beneficiarioId }: { beneficiarioId: string }) {
  return (
    <FormularioAcao acao={registrarTentativa}>
      {(pendente) => (
        <>
          <input type="hidden" name="beneficiario_id" value={beneficiarioId} />
          <div className="grid grid-cols-2 gap-3">
            <Campo label="Canal do contato">
              <Select name="canal" defaultValue="whatsapp">
                <option value="whatsapp">WhatsApp</option>
                <option value="telefone">Telefone</option>
                <option value="email">E-mail</option>
                <option value="sms">SMS</option>
              </Select>
            </Campo>
            <Campo label="Resultado">
              <Select name="resultado" defaultValue="sem_resposta">
                <option value="sem_resposta">Sem resposta</option>
                <option value="numero_invalido">Número inválido</option>
                <option value="recusou">Recusou</option>
                <option value="sucesso">Falou com o beneficiário</option>
                <option value="outro">Outro</option>
              </Select>
            </Campo>
          </div>
          <Campo label="Observação (opcional)">
            <Input name="motivo" />
          </Campo>
          <Button type="submit" variant="outline" disabled={pendente}>{pendente ? "Registrando..." : "Registrar tentativa"}</Button>
        </>
      )}
    </FormularioAcao>
  );
}

export function FormDispensa({ beneficiarioId, motivos }: { beneficiarioId: string; motivos: Opcao[] }) {
  return (
    <FormularioAcao acao={dispensar}>
      {(pendente) => (
        <>
          <input type="hidden" name="beneficiario_id" value={beneficiarioId} />
          <Campo label="Motivo da dispensa">
            <Select name="motivo_id" required defaultValue="">
              <option value="" disabled>Selecione</option>
              {motivos.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}
            </Select>
          </Campo>
          <Campo label="Observação (opcional)">
            <Textarea name="observacao" />
          </Campo>
          <Button type="submit" variant="outline" disabled={pendente}>{pendente ? "Salvando..." : "Dispensar entrevista"}</Button>
        </>
      )}
    </FormularioAcao>
  );
}
