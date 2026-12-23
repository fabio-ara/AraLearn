import { readSupabaseRuntimeConfig } from "../supabase/runtimeConfig.js";
import { renderUiIcon } from "./renderUiIcons.js";

export function mountAssistantConnectionSettings(root) {
  const config = readSupabaseRuntimeConfig();
  root.innerHTML = `<div class="assistant-connection" data-assistant-mcp>
    <p>Adicione este endereço nas conexões do seu assistente e autorize sua conta AraLearn.</p>
    <label for="assistant-server-address">Endereço MCP</label>
    <input class="study-field-control" id="assistant-server-address" data-assistant-address type="url" readonly spellcheck="false">
    <button type="button" data-assistant-copy title="Copiar endereço" aria-label="Copiar endereço">${renderUiIcon("copy", "account-settings-action-icon")}</button>
    <p data-assistant-status role="status" aria-live="polite"></p>
    <a href="https://github.com/fabio-ara/AraLearn/blob/main/docs/conectar-assistente.md" target="_blank" rel="noopener noreferrer">Como conectar (nova aba)</a>
  </div>`;
  const address = root.querySelector("[data-assistant-address]");
  const button = root.querySelector("[data-assistant-copy]");
  const status = root.querySelector("[data-assistant-status]");
  address.value = config.configured ? `${config.projectUrl}/functions/v1/aralearn-authoring-mcp` : "";
  button.disabled = !address.value;
  if (!address.value) status.textContent = "A conexão não está disponível nesta instalação. Consulte a pessoa responsável pelo AraLearn.";
  button.addEventListener("click", async () => {
    try {
      await globalThis.navigator.clipboard.writeText(address.value);
      status.textContent = "Endereço copiado. Cole na conexão do seu assistente.";
    } catch {
      address.focus();
      address.select();
      status.textContent = "Selecione e copie o endereço acima. O navegador não permitiu a cópia automática.";
    }
  });
}
