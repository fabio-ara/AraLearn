# Uso do aplicativo

O AraLearn pode ser usado no navegador, instalado a partir dele ou aberto no aplicativo Android. A interface principal é **Estudo**, onde a pessoa escolhe cursos, aprende, responde às práticas, retoma o percurso e edita o próprio conteúdo quando é proprietária. A criação mais ampla pode continuar por um assistente conectado. O [guia do estudante](guia-estudante.md) acompanha o percurso de estudo; o [guia da pessoa autora](guia-professor-autor.md) apresenta criação, edição e revisão.

## Conceitos para começar

Uma conta vincula cursos e progresso à pessoa. O identificador público, como `@nome`, e uma foto opcional ficam em **Configurações → Conta** e ajudam outras pessoas a encontrar a conta para compartilhar cursos.

O seletor **Estudo / Perfil** fica no alto da tela inicial. **Estudo** reúne cursos próprios, compartilhados e públicos. **Perfil** é um espaço reservado: você pode estudar sem preencher um perfil, e essa área ainda não coleta dados nem oferece personalização. O Perfil não se confunde com o identificador público da conta.

O aplicativo guarda no dispositivo uma cópia do conteúdo carregado e do estado de estudo. Essa cópia permite continuar sem conexão. **Sincronizar** é enviar alterações locais e consultar atualizações disponíveis no servidor, conforme o modo escolhido em [Trabalhar sem conexão](#trabalhar-sem-conexão).

## Criar uma conta

1. Na tela de acesso, use **Criar conta**.
2. Informe e-mail e senha com pelo menos oito caracteres.
3. Envie o formulário e, se for solicitada confirmação, abra a mensagem recebida.
4. Volte ao aplicativo e entre.
5. Escolha seu identificador público quando solicitado.

Cada pessoa deve usar sua própria conta para que cursos, progresso e contribuições permaneçam associados a ela.

## Entrar e recuperar a senha

Informe e-mail e senha e use **Entrar**. A preparação mostra as etapas **Dispositivo**, **Conta** e **Cursos**. Se a entrada for aberta por um link de estudo, o aplicativo conserva o destino e retorna a ele depois da autenticação.

Para recuperar a senha, use **Recuperar senha**, informe o e-mail, abra o link recebido e defina a nova senha. Se o link não for aceito, solicite outro pelo aplicativo.

## Alterar perfil e aparência

Abra **Configurações** pelo botão de conta no cabeçalho de Estudo. O painel separa as escolhas vinculadas à conta das que valem somente no dispositivo. Os [grupos de configurações](configuracoes.md) apresentam cada opção e seu alcance.

Em **Conta**, o identificador aceita de 3 a 30 caracteres: letras sem acentos, números, ponto, sublinhado ou hífen. Deve começar e terminar com letra ou número. Você pode digitar `@` no início; as letras maiúsculas são convertidas. Se o identificador estiver ocupado, escolha outro.

Em **Foto do perfil**, escolha uma imagem JPEG, PNG ou WebP de até 512 KiB, aproximadamente meio megabyte. Use **Remover foto** para retirar uma imagem existente. Volte a Conta e salve. Se uma gravação ficar sem confirmação, siga a recuperação indicada antes de escolher outro arquivo; a [solução de problemas](solucao-de-problemas.md#a-foto-de-perfil-não-é-aceita) explica como continuar.

Em **Aparência**, escolha o tema do sistema, claro ou escuro. Essa preferência fica no dispositivo. Não há preferências pessoais de autoria para configurar: o processo de cada tarefa pertence ao trabalho corrente.

<a id="ações-deste-curso"></a>

## Estudo, Perfil e ações do curso

**Estudo** reúne a lista de cursos disponíveis, a prévia do curso selecionado, a fila **Rever**, o botão **Criar curso privado** e o estado da sincronização. Use o seletor **Curso** para trocar a prévia; **Abrir** inicia o percurso pelo curso ou pelo ponto salvo.

O botão **Perfil** do seletor superior abre a página reservada. Ela informa que a pessoa pode estudar sem preencher um perfil e que a personalização dos cursos ainda não está disponível. Não há campos, envio de dados ou coleta nessa página.

Na prévia do curso escolhido, o botão **Ações deste curso** abre o menu de ações. Os itens disponíveis variam conforme a propriedade, a conexão e o progresso:

- **Compartilhar curso** abre visibilidade pública ou privada, acesso de pessoas, permissão de cópia e política de estudo por revisão.
- **Fontes e arquivos** abre as fontes do curso, seus documentos PDF, vínculos, âncoras e regras de acesso.
- **Áudio do curso** abre a configuração de voz, o envio de arquivos WAV PCM ou MP3 e a geração de voz.
- **Copiar curso** aparece quando o proprietário ou a origem autorizam uma cópia independente.
- **Zerar progresso** aparece quando há conclusões no curso.
- A última ação exclui um curso próprio, remove da cópia local um curso público ou sai de um curso compartilhado.

As ações que alteram o estado no servidor exigem conexão. O aplicativo informa indisponibilidade, confirmação e recuperação de cada operação.

## Abrir e percorrer um curso

Escolha o curso e use **Abrir**. O conteúdo é dividido em curso, módulos, lições, microssequências e unidades de estudo. Navegue pelos níveis até a unidade; **Voltar** retorna à origem real da navegação e **Home** abre a tela inicial de Estudo.

A primeira abertura precisa de conexão para carregar o curso. Depois, o conteúdo obtido pode ficar disponível sem rede. A prévia indica se a cópia local pode ser aberta ou se ainda depende de conexão.

## Links de estudo e retomada

Os links internos de um curso usam `#/estudo/<curso>[/<módulo>/<lição>/<microssequência>/<unidade>]`. Quando um link aponta para um objeto específico, os parâmetros `alvo` e `id` identificam o módulo, a lição, a microssequência, a explicação ou a unidade; `revisao` registra a versão esperada. Links devolvidos pelo MCP abrem a explicação ou a unidade correspondente.

Se o endereço for inválido, estiver indisponível ou a conta não tiver acesso, o aplicativo mostra uma mensagem e oferece voltar ao início de Estudo. Ele não abre outro curso como substituto. Ao cancelar uma entrada exigida por um link, um curso público confirmado pode continuar aberto; os demais casos voltam ao início.

## Responder, avançar e rever

Responda à atividade e use **Continuar** para conferir a tentativa. Complete os campos indicados e leia o retorno. Se houver erro, use **Tentar de novo** ou **Ver resposta**; o avanço fica disponível depois do acerto ou da consulta à solução. O progresso registra o ponto alcançado para permitir a retomada. O [guia do estudante](guia-estudante.md#responder-a-uma-prática) explica o retorno.

**Marcar para rever** acrescenta a unidade à seção **Rever** da tela inicial. O mesmo controle retira a marca. Também é possível remover um item diretamente nessa lista e usar **Desfazer**.

## Registrar uma observação

Entre numa conta, abra **Observações** na unidade, escreva até 2.000 caracteres e use **Enviar observação**. A categoria é opcional: **Sem categoria** permite enviar o texto sem classificá-lo. Você pode manter várias contribuições na mesma unidade, abrir uma para editar ou retirá-la.

O texto fica disponível para você e para o proprietário, junto do contexto da contribuição. Ao fechar e reabrir o painel no mesmo contexto, o texto em edição é conservado. [Observações](observacoes-pedagogicas.md) explica resposta, triagem e correção.

## Zerar o progresso

Na prévia do curso, abra **Ações deste curso** e escolha **Zerar progresso**. Confira o título na confirmação. A ação reinicia o progresso e o ponto de retomada daquele curso e mantém conteúdo, marcas **Rever**, observações e outros cursos.

Dentro do percurso, o botão de reinício de uma lista ou de uma unidade aparece conforme o escopo disponível. A confirmação indica o ponto da estrutura a partir do qual o progresso será reiniciado.

## Criar um curso privado

Na tela de Estudo, use o botão **Criar curso privado**, informe título e objetivo e confirme. O curso começa privado. O diálogo informa que o trabalho pode continuar pelo assistente conectado; o aplicativo não possui mais uma área separada de criação com Planejamento, Conteúdo e Parâmetros.

Para desenvolver ou alterar o curso com um assistente, conecte um cliente compatível e peça leitura, planejamento, produção ou correção. O [guia por conversa](criar-cursos-pelo-chat.md) apresenta o percurso, e os [fluxos e contratos](fluxos-prompts-e-contratos.md) explicam como cada tarefa recebe seu processo e seu mandato. Não há perfis de autoria nem parâmetros manuais pessoais salvos na conta.

## Usar as ferramentas da unidade

As ferramentas ficam junto aos controles da unidade. **Mais ferramentas** revela as que estão fora da fileira principal. Ao fechar uma ferramenta, a leitura continua no ponto em que estava. Cada unidade oferece os apoios pertinentes, como calculadora, dicionário ou uma leitura de consulta. Algumas consultas dependem de um serviço externo.

O mesmo botão abre e fecha a calculadora dentro da unidade ou da Explicação. A última conta permanece no dispositivo e pode ser retomada em outra microssequência. Use **Limpar** para apagar a expressão e o resultado. A calculadora tem teclado numérico, teclado científico e ajuda. No desktop, também aceita o teclado físico. Veja [Ferramentas de cálculo e consulta](ferramentas-calculo-e-consulta.md).

## Gerir áudio do curso

No proprietário e com conexão, abra **Ações deste curso**, opção **Áudio do curso**. O painel tem três abas: **Configuração**, **Enviar áudio** e **Gerar voz**. Em **Configuração**, escolha idioma, velocidade e voz preferida. Em **Enviar áudio**, selecione WAV PCM ou MP3, confira a prévia e use **Guardar áudio**. Em **Gerar voz**, informe o texto e autorize o envio ao serviço configurado, que depende de credencial e cota próprias.

O limite é de 20 MiB por arquivo e de 64 MiB para o conjunto de documentos PDF e arquivos de áudio do curso. Um MiB equivale a 1.048.576 bytes. [Áudio](audio.md) explica formatos, autoria da gravação e privacidade.

<a id="manter-fontes-pdfs-e-proveniência"></a>

## Manter fontes, documentos e proveniência

Com conexão, abra **Ações deste curso**, opção **Fontes e arquivos** para consultar, cadastrar ou editar fontes. O painel reúne dados bibliográficos, **âncoras** que localizam páginas ou seções, vínculos com o conteúdo e a disponibilidade de arquivos. Documentos anexados em PDF têm limite de 20 MiB por arquivo e compartilham a cota do curso com o áudio.

A página [Fontes, citações e referências](fontes-e-citacoes.md) explica como relacionar uma afirmação ao trecho da obra, ajustar a visibilidade e preservar vínculos ao editar. No estudo, siga uma citação sobrescrita ou abra **Fontes da unidade**; **Explicação** apresenta as referências próprias dessa base.

## Editar uma unidade no próprio conteúdo

O proprietário pode usar **Editar** em Estudo. Na unidade, **Editar texto desta unidade** destaca apenas os campos textuais permitidos pelo componente. Escolha o título ou um trecho editável, altere o texto e use **Salvar edição**. **Desfazer** e **Refazer** atuam no rascunho; **Cancelar** abandona esse rascunho. A edição conserva a unidade, suas fontes e seus vínculos e valida o componente antes de gravar. Se uma resposta de gravação se perder, a interface pede confirmação do mesmo pedido antes de iniciar outro.

Ao abrir **Explicação**, o proprietário encontra **Editar explicação**. O título e os campos textuais dos componentes ficam editáveis no próprio painel; **Salvar explicação** grava a versão validada e **Cancelar edição** restaura a leitura. As ferramentas de consulta ficam desabilitadas enquanto a edição está aberta. Se outra sessão mudou o curso, releia a versão atual antes de salvar.

Nos níveis de curso, módulo, lição e microssequência, **Editar** permite alterar título, objetivo e ordem dos elementos filhos. A edição estrutural e a edição textual preservam as regras de propriedade.

O proprietário pode tocar em **Assistência por IA** na unidade ou na Explicação e usar o mesmo botão para fechar. O painel preserva a navegação e mostra a conversa da tela atual. Cada unidade e cada Explicação guardam separadamente até oito trocas neste dispositivo. A Explicação pode ser consultada a partir de qualquer unidade da microssequência.

Use **Escolher trechos** para limitar uma alteração ou **Acrescentar unidades à microssequência** para pedir novos exemplos. Na Explicação, você pode pedir correções de trechos de parágrafos. Toque no destaque para comparar uma sugestão. **Confirmar e salvar** aplica a prévia e grava a mudança depois de conferir a revisão do curso.

Em **Configurar IA**, escolha DeepSeek ou OpenCode Go, selecione o modelo e guarde ou apague a chave do serviço para esta conta e dispositivo. O [capítulo de assistência](assistencia-por-ia.md#contexto-enviado) descreve os dados enviados, as condições de uso e as demais opções de edição.

## Conceder e revogar acesso

Com o curso selecionado em Estudo e conexão, abra **Ações deste curso**, opção **Compartilhar curso**. Nesse diálogo, o proprietário define se o curso será privado ou público, a disponibilidade dos arquivos para visitantes e a política de estudo — conteúdo completo salvo ou somente conteúdo revisado.

Para conceder acesso a uma pessoa, informe o identificador público e selecione o resultado encontrado. A concessão permite estudar e enviar observações; permitir cópia é uma escolha separada e cria outro curso independente para a pessoa destinatária. Para revogar, use a ação junto ao identificador e confirme. Cópias já criadas permanecem com quem as obteve.

Retirar uma concessão individual preserva o acesso público, quando existente. Voltar o curso a privado encerra novos acessos públicos e mantém as concessões individuais. As fontes e os arquivos podem ter exceções próprias em **Fontes e arquivos**. [Privacidade](privacidade.md) desenvolve acesso e conservação dos dados.

## Trabalhar sem conexão

Abra o curso com conexão e aguarde o carregamento antes de depender da cópia local. Sem rede, a prévia informa quando a cópia está disponível ou quando ainda é necessário conectar para abrir o curso. A seleção e o ponto de estudo ficam no dispositivo.

Progresso, marcas **Rever** e observações pendentes possuem filas próprias. Em **Configurações → Sincronização e dados deste dispositivo**, o modo **Automática** procura enviar essas mudanças e consultar atualizações quando há conexão. **Manual** aguarda a ação explícita da nuvem. Salvar uma edição direta, abrir fontes ou áudio e enviar uma observação continuam sendo ações explícitas nos dois modos.

O indicador de nuvem comunica pendência, envio, falha, indisponibilidade ou conflito. Diante de um conflito, compare as versões e escolha como resolver antes de atualizar. Um rascunho aberto pode adiar a atualização para conservar o texto em edição.

Edições diretas e tarefas pelo MCP dependem do estado atual do servidor: releia o curso e confira o conteúdo antes de gravar outra alteração. Se uma gravação foi confirmada e a atualização da tela falhou, use a sincronização para conferir o conteúdo salvo. A [persistência e sincronização](persistencia-relacional.md) descreve a cópia local, as filas e os conflitos.

Em **Progresso sem conta**, confira os cursos guardados no dispositivo e escolha quais acrescentar à conta atual. A operação reúne conclusões e marcas, conservando a posição de leitura e o progresso existente na conta. Os dados de visitante continuam separados e disponíveis. No modo manual, o estado incorporado aguarda a sincronização solicitada.

<a id="trabalhar-com-um-assistente-a-partir-da-autoria"></a>

## Trabalhar com um assistente conectado

Na conversa com um assistente externo autorizado, indique o curso e o que deseja discutir: planejamento, uma explicação ou uma unidade. Peça que ele leia o conteúdo salvo e o contexto necessário antes de propor uma mudança. O assistente executa as 49 ferramentas de autoria oferecidas pelo [MCP](autoria-mcp.md).

Cada tarefa recebe seu processo e seu mandato no próprio pedido. Não há perfis nem parâmetros manuais pessoais a consultar. O servidor confere propriedade, revisão, referências e autorização antes de gravar.

Depois de uma alteração, abra o link retornado para conferir o objeto no Estudo. Se necessário, use a atualização do cabeçalho ou a sincronização. Uma alteração de conteúdo pode desatualizar pareceres e declarações de revisão; a decisão humana continua expressa e vinculada à base examinada.

## Sair

Em **Configurações → Conta**, use **Sair**. A sessão é encerrada, mas cursos e dados já guardados podem permanecer no dispositivo. Uma alteração que ainda existe apenas no formulário aberto será perdida, conforme a confirmação. **Sair** preserva a configuração local da Assistência por IA, inclusive a chave cifrada de cada serviço, o histórico das unidades e Explicações e o último cálculo.

**Remover dados deste dispositivo** remove os dados locais da conta ativa, incluindo a configuração local da Assistência por IA, e mantém a sessão. **Sair e remover dados deste dispositivo** realiza os dois efeitos. Os dados de outras contas são preservados. Em outro dispositivo, a configuração da Assistência por IA precisa ser refeita. Antes de confirmar, confira o que ainda aguarda envio; alterações não sincronizadas podem ser perdidas.

## Excluir a conta

Abra **Configurações → Conta → Excluir conta** e digite exatamente `EXCLUIR MINHA CONTA`. A operação exige conexão e remove irreversivelmente a conta, seus cursos próprios e os arquivos correspondentes. As contribuições em cursos de outras pessoas seguem as regras de [retenção e privacidade](privacidade.md).

Se ocorrer uma interrupção, siga a recuperação apresentada. Alguns arquivos podem já ter sido removidos antes do término; repetir pelo controle indicado confirma ou conclui a mesma exclusão. Se a conta já foi excluída e outra aba impede remover os dados locais, feche essa aba e repita somente a remoção do dispositivo.

## Aplicativo Android

O aplicativo Android executa a mesma interface web. O botão Voltar fecha primeiro diálogos e painéis, depois sai do Perfil reservado, em seguida percorre o histórico de Estudo e, por fim, encerra o aplicativo após confirmar o envio das operações locais. A instalação, a autenticação e os testes do pacote estão em [`android/README.md`](../android/README.md).

## Limites atuais

As [Capacidades e limites atuais](estado-atual-e-roadmap.md) reúnem o alcance vigente do estudo, da edição, do acesso e do MCP conectado. O [Estado de estudo não punitivo](estado-de-estudo-nao-punitivo.md) explica como interpretar progresso e marcas pessoais. Para recuperar uma falha, consulte [Solução de problemas](solucao-de-problemas.md).
