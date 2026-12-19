# Configurações do aplicativo

Abra **Configurações** pelo botão de conta no cabeçalho da tela inicial, em Estudo ou Autoria. O painel separa as escolhas pelo lugar em que produzem efeito: algumas pertencem à conta; outras valem somente no dispositivo atual. Fechar o painel devolve o contexto em que você estava; **Voltar** ou Escape sai primeiro do grupo aberto.

| Grupo | Para que serve | Onde a escolha vale |
| --- | --- | --- |
| **Conta** | Entrar, alterar identificador e foto, sair ou excluir a conta | Conta da pessoa, conforme a ação |
| **Aparência** | Escolher tema do sistema, claro ou escuro | Dispositivo atual |
| **Sincronização e dados deste dispositivo** | Escolher quando enviar e consultar mudanças, reunir progresso sem conta ou limpar dados locais | Dispositivo atual |
| **Preferências de autoria** | Guardar como deseja trabalhar com o assistente | Padrão pessoal salvo na conta |
| **Conectar assistente** | Preparar a conexão e seguir a autorização no aplicativo de conversa escolhido | Conexão autorizada com a conta AraLearn |

Sem conta, os mesmos grupos informam o que está disponível. Aparência permite alterar o tema; Sincronização permite cuidar do progresso local, incluindo remover somente os dados de visitante. Essa limpeza conserva os dados das contas existentes. Para editar preferências pessoais de autoria, é necessário entrar. **Manutenção** aparece apenas para quem tem o papel administrativo autorizado.

Em **Conectar assistente**, você encontra dois canais. O **Model Context Protocol (MCP)** permite que um aplicativo de conversa descubra e utilize as ferramentas do AraLearn. Seu endereço pode ser copiado antes do login. A opção **Conexão por OpenAPI** oferece operações descritas em um formato padronizado e exige uma conta para gerar credenciais e vincular o assistente. O [guia de conexão](conectar-assistente.md) orienta a escolha; o [manual ilustrado do ChatGPT](chatgpt.md) apresenta os dois percursos nesse aplicativo.

## Preferências pessoais

Você pode pedir um curso sem preencher nada. Se quiser combinar pausas para conferir o trabalho, escolha a frequência em **Preferências de autoria**. A autorização dada na conversa continua definindo o que o assistente pode fazer.

Se já tiver escolhido um foco, uma cadência, pontos de revisão ou ajustes de diálogo, confira essas escolhas no mesmo painel. Você pode desfazer cada uma separadamente. Mudar a frequência preserva as outras escolhas e o trabalho que já está em andamento.

Para orientar um curso específico, abra **Controle do curso** em Autoria. Escreva, por exemplo, “Mostre o resultado antes de me pedir que faça a conta”. As demais opções permitem consultar as decisões, sua origem e seu alcance ou desfazer uma atribuição local. As [preferências de autoria](parametros-de-autoria.md) também estão disponíveis ao assistente conectado.

As preferências salvas orientam os trabalhos seguintes. O material já produzido conserva suas escolhas até que você solicite e inspecione uma alteração nele.

## Guardar e retomar uma edição

O painel conserva o rascunho quando você fecha e reabre. Se os dados da conta mudarem em outro acesso, compare os valores salvos. Você pode carregá-los ou manter suas alterações sobre a versão mais recente.

Se uma gravação ficar sem confirmação, use a recuperação indicada no painel. Ela verifica primeiro se o servidor recebeu a alteração anterior, evitando que outro envio substitua ou duplique o trabalho. As edições feitas depois do envio permanecem no rascunho. [Solução de problemas](solucao-de-problemas.md#o-formulário-reapareceu-depois-de-salvar) explica esse caso.

## Conta, aparência e dados locais

As instruções de cadastro, perfil, tema, saída e exclusão estão em [Uso do aplicativo](uso-do-app.md). Para preparar estudo sem rede e escolher quando sincronizar, veja o [guia do estudante](guia-estudante.md#escolher-quando-sincronizar).

## Verificação técnica

Para quem desenvolve, o teste de [Configurações no navegador](../tests/e2e/common-settings.spec.js) usa a interface e o armazenamento local reais, com respostas controladas do serviço. Ele verifica o retorno ao contexto, a preservação de rascunhos, mudanças vindas de outra sessão e a recuperação de gravações. O teste da [superfície de Autoria](../tests/runtime/course-authoring-surface.test.js) confere também a abertura do painel no curso sem trocar de rota.

Esses testes examinam o comportamento da interface. As verificações de autenticação, gravação no servidor e integração pelos canais têm escopos próprios, reunidos no [guia de desenvolvimento](guia-desenvolvedor.md).
