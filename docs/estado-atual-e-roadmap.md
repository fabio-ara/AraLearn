# Capacidades e limites atuais

O AraLearn reúne estudo e criação de cursos em uma única interface pública. Em **Estudo**, a pessoa escolhe um curso, percorre explicações e unidades, responde às práticas, retoma o ponto interrompido e, quando é proprietária, edita textos diretamente. A criação mais ampla pode ser conduzida por um assistente conectado. O seletor **Perfil** está reservado e não coleta dados.

A referência de implementação é **0.0.151**, conferida em **2026-12-30**. A seção de [verificação técnica](#verificação-técnica) encaminha às evidências e aos testes correspondentes.

## Quadro de capacidades

Um **visitante** abre cursos públicos sem entrar numa conta. Uma **pessoa com acesso** estuda os cursos permitidos à sua conta e, autenticada, pode registrar observações. O **proprietário** criou ou copiou o curso e responde por sua edição, revisão e acesso. O papel de **administrador** fica restrito à manutenção do serviço.

| Capacidade | Quem pode usar | Conexão e condições | Limites e aprofundamento |
| --- | --- | --- | --- |
| Estudar, responder, marcar para rever e retomar | visitante em curso público ou pessoa com acesso | internet no primeiro carregamento e na sincronização; depois, o conteúdo guardado permite continuar sem conexão | [guia do estudante](guia-estudante.md) |
| Consultar a explicação e as fontes | visitante em curso público ou pessoa com acesso | conteúdo guardado dispensa internet; documentos e áudios têm regras próprias | a explicação pode existir antes ou depois das unidades; [explicação e revisão humana](explicacao-e-revisao-humana.md) |
| Editar diretamente textos da unidade e da explicação | proprietário | internet para gravar e conferir a versão atual | edição com desfazer, refazer, salvar e cancelar; preserva vínculos e validações; [uso do aplicativo](uso-do-app.md#editar-uma-unidade-no-próprio-conteúdo) |
| Ajustar título, objetivo e ordem em níveis do curso | proprietário | internet para gravar e conferir a versão atual | a edição estrutural permanece no próprio Estudo; [guia da pessoa autora](guia-professor-autor.md#inspecionar-e-ajustar-no-aplicativo) |
| Conversar com a IA na unidade e na Explicação ou pedir mudanças na estrutura do curso | proprietário | internet, curso sincronizado e chave própria para enviar. Histórico recente de cada tela disponível localmente | confira a prévia antes de aplicar ou salvar. Veja a [assistência por IA](assistencia-por-ia.md) |
| Criar um curso privado | pessoa autenticada | internet | título e objetivo; o curso começa privado e pode continuar pelo assistente; [uso do aplicativo](uso-do-app.md#criar-um-curso-privado) |
| Usar Ações deste curso | proprietário ou pessoa com acesso, conforme a ação | conexão para compartilhar, consultar fontes e áudio, copiar ou alterar o ciclo de vida; ações locais aparecem mesmo sem rede | menu reúne compartilhamento, fontes e arquivos, áudio, cópia, reinício de progresso e saída ou exclusão; [uso do aplicativo](uso-do-app.md#ações-deste-curso) |
| Registrar observações | pessoa autenticada com acesso | internet para enviar; uma observação pendente pode aguardar no dispositivo | a contribuição chega ao proprietário para triagem e correção; [observações](observacoes-pedagogicas.md) |
| Conceder, revogar ou tornar público | proprietário | internet para alterar o acesso e abrir o curso pela primeira vez | conteúdo, arquivos e permissão de cópia seguem regras próprias; [acesso](uso-do-app.md#conceder-e-revogar-acesso) |
| Planejar e produzir por partes na conversa de um curso próprio | proprietário com autoria habilitada | internet, configuração da IA e autorização de consumo no aparelho | a conversa e o trabalho em pausa ficam no aparelho de origem |
| Conduzir a criação por MCP | proprietário | internet e um cliente compatível com MCP remoto e OAuth | 49 ferramentas; cada tarefa usa o processo e o mandato correntes do curso; [autoria por MCP](autoria-mcp.md) |
| Consultar, comparar e exportar registros de autoria | proprietário dos cursos consultados | internet e uma tarefa autorizada do assistente | os dados descrevem o estado salvo; [dados de autoria](analytics-instrucionais.md) |
| Inspecionar e declarar revisão humana | proprietário, por tarefa autorizada no canal conectado | internet para ler a base e gravar a decisão | a declaração é separada da edição, da correção e da aprovação de observação; [explicação e revisão humana](explicacao-e-revisao-humana.md) |
| Sincronizar automaticamente ou de forma manual | pessoa com conta ou visitante no dispositivo | a preferência pertence ao dispositivo; o modo manual aguarda a ação explícita da nuvem | progresso, marcas e observações têm filas próprias; [sincronização](uso-do-app.md#trabalhar-sem-conexão) |
| Usar o aplicativo Android | pessoa com conta ou visitante | mesma interface web empacotada; conteúdo carregado pode ser estudado sem rede | botão Voltar segue a ordem da interface; [Android](../android/README.md) |
| Executar manutenção dos dados | administrador autorizado | internet; cada operação é verificada novamente no servidor | [privacidade](privacidade.md) |

Não há perfis nem parâmetros manuais pessoais de autoria persistidos na conta. As escolhas de configuração de um curso pertencem ao próprio curso e podem ser consultadas ou ajustadas por tarefas autorizadas. Para integrar um cliente, veja os [fluxos, instruções e contratos](fluxos-prompts-e-contratos.md).

## Estudo

A tela inicial reúne o seletor de área — **Estudo** e **Perfil** —, o seletor de curso, uma prévia com objetivo, progresso e disponibilidade local, o botão para criar curso privado e a fila **Rever**. O seletor de curso apresenta cursos próprios, compartilhados e públicos, com a relação de acesso indicada.

O seletor **Perfil** abre uma página reservada. Ela informa que a pessoa pode estudar sem preencher um perfil e que a personalização dos cursos ainda não está disponível. Nenhum dado é solicitado nessa página. O identificador público e a foto opcional usados para compartilhamento continuam em **Configurações → Conta**.

Em **Ações deste curso**, o menu da prévia permite ao proprietário compartilhar o curso, abrir **Fontes e arquivos**, abrir **Áudio do curso**, copiar quando houver permissão e zerar o progresso. Também reúne a exclusão de um curso próprio ou a saída de um curso compartilhado e a remoção de um curso público da cópia local. Algumas ações dependem de conexão.

O curso organiza o conteúdo em módulos, lições, microssequências didáticas e unidades de estudo. Dentro da unidade, a pessoa lê, responde a escolhas, lacunas ou ordenações e recebe retorno. **Explicação** abre a base compartilhada pela microssequência; **Fontes da unidade** apresenta as referências específicas da unidade. **Voltar** retorna à origem real da navegação e **Home** abre a tela inicial.

O proprietário encontra **Visualizar**, **Editar** e **Assistência por IA** no contexto da unidade. A edição direta atua nos campos textuais permitidos pelo componente, conserva título, fontes e estrutura e oferece desfazer, refazer, salvar e cancelar. Uma edição estrutural altera título, objetivo e ordem dos níveis. Na Explicação, **Editar explicação** permite alterar o título e os campos textuais disponíveis. **Salvar explicação** grava a versão validada. A calculadora e a conversa com a IA abrem e fecham dentro da área de leitura. O último cálculo acompanha o estudante no dispositivo. Cada unidade e cada Explicação têm conversas separadas.

### Rotas de estudo e links diretos

As rotas públicas de estudo usam a forma `#/estudo/<curso>[/<módulo>/<lição>/<microssequência>/<unidade>]`. Parâmetros opcionais `alvo`, `id` e `revisao` identificam um objeto específico, como uma unidade ou a explicação de uma microssequência, e a versão do curso. Links devolvidos pelo MCP usam esse formato para abrir o objeto autorizado no Estudo.

Um endereço inválido, indisponível ou sem autorização exibe uma mensagem e oferece retorno ao início de Estudo. O aplicativo não troca silenciosamente o curso solicitado por outro. Ao abrir um link que exige conta, a entrada preserva o destino e retorna a ele depois da autenticação; o cancelamento só mantém um curso público confirmado.

## Criação, edição e revisão

A criação de um curso pode começar pelo botão **Criar curso privado** ou por um assistente conectado. O diálogo inicial pede título e objetivo e informa que o trabalho pode continuar pelo assistente. O servidor mantém o mapa curricular, as explicações, as unidades, as fontes e os registros de revisão.

O catálogo humano de autoria está na versão **13.0.0** no código local e contém **49 tarefas**. O ambiente publicado mantém a versão efetivamente implantada até a promoção da candidata. O **MCP** publica as 49 tarefas como ferramentas de autoria, com OAuth 2.1 e o mesmo contrato de autorização e recuperação do servidor. A versão 0.0.142 retira a integração de autoria por Actions e mantém duas funções remotas: `aralearn-course-api` e `aralearn-authoring-mcp`.

O processo de uma tarefa usa a referência de mandato derivada da conta, do curso e das condições correntes, ou uma autonomia expressa para aquele curso. O mandato não cria preferências pessoais persistentes. A configuração de desenho continua pertencendo ao curso e aos seus objetos: tarefas autorizadas podem consultar ou fixar escolhas, e cada unidade conserva a configuração aplicada na produção. A [referência de processo por tarefa](parametros-de-autoria.md) desenvolve essa distinção.

A revisão humana é declarada por uma tarefa autorizada sobre o conteúdo salvo identificado. Ela permanece distinta da edição direta, da correção e do parecer de inspeção por IA. Uma mudança material pode desatualizar a declaração e exigir nova inspeção. Observações de estudantes e observações autorais seguem regras próprias de alvo e decisão, conforme [Observações pedagógicas](observacoes-pedagogicas.md).

## Dados, acesso e ciclo de vida

Todo curso nasce privado. O proprietário decide a visibilidade pública, as concessões individuais, a permissão de cópia e o acesso aos arquivos. A política de estudo pode oferecer todo o conteúdo salvo ou restringir a leitura ao conteúdo com revisão atual. Essas decisões são independentes.

Os controles de conta, dispositivo e curso têm efeitos distintos. **Sair** encerra a sessão e pode manter a cópia local. **Sair e remover dados deste dispositivo** encerra a sessão e remove os dados locais da conta ativa. **Excluir conta** remove de forma irreversível a conta, os cursos próprios e os arquivos associados. Os dados de outras contas no mesmo dispositivo são preservados. O [Uso do aplicativo](uso-do-app.md#sair) descreve cada efeito.

A **Manutenção** administrativa é verificada novamente no servidor antes de remover resíduos classificados. A [política de privacidade](privacidade.md) descreve finalidades, retenção e direitos.

## Aplicação web e Android

O AraLearn funciona no navegador, pode ser instalado a partir dele e também é distribuído como aplicativo Android. A mesma aplicação web executa no navegador e na `WebView` Android, com a cópia de estudo no IndexedDB. Documentos e arquivos de áudio obedecem a regras próprias de acesso e transferência.

No Android, o botão Voltar fecha primeiro o diálogo ou painel sobreposto, depois sai do Perfil reservado, depois retorna no percurso de Estudo e, quando não há mais histórico, encerra o aplicativo após confirmar o envio das operações locais. O [guia do Android](../android/README.md) descreve a composição, a segurança e a verificação do pacote.

A sincronização do estudo pode ser automática ou manual, e a escolha pertence ao dispositivo. O modo manual não impede verificações de acesso nem gravações explicitamente solicitadas. A [persistência](persistencia-relacional.md) detalha réplica, filas e conflitos.

## Verificação técnica

A [matriz de conformidade técnica](matriz-conformidade-tecnica.md) relaciona capacidades, código e verificações. O [guia do desenvolvedor](guia-desenvolvedor.md) reúne os comandos e os testes por área, incluindo as rotas `#/estudo/...`, as telas de Perfil e de ações, a edição direta e o aplicativo Android.

A [verificação local do MCP](prova-local-canais-autoria.md) permite exercitar a autoria pelo MCP contra o serviço local. O catálogo de 49 tarefas é conferido pelos testes do servidor MCP. O funcionamento em um cliente externo depende ainda de conexão, autorização e compatibilidade desse cliente.

## Avaliação e desenvolvimento

Compreensão, aprendizagem e transferência para novas situações exigem investigação com pessoas, tarefas e instrumentos adequados. O [protocolo de avaliação](protocolo-avaliacao-artefato.md) relaciona perguntas, métodos e evidências para examinar esses efeitos.

O [benchmark editorial](benchmark-footprint-editorial.md) reúne medidas experimentais de ocupação visual e hipóteses para investigações posteriores. O quadro de capacidades registra o que está implementado e verificado para cada finalidade; resultados de testes técnicos não substituem evidência de aprendizagem.
