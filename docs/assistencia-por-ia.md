# Assistência por modelo de linguagem

Um modelo de linguagem gera texto a partir das instruções e do contexto que recebe. No AraLearn, essa capacidade pode ajudar a planejar um curso, desenvolver explicações e preparar atividades. A pessoa autora define a finalidade, discute a proposta e inspeciona o conteúdo e sua relação com as fontes.

A assistência pode ocorrer numa conversa externa conectada ou sobre um trecho aberto no próprio aplicativo. O curso permanece salvo e pode ser retomado entre sessões. Em cada fluxo, mudam o contexto recebido pelo assistente, o alcance da alteração e a forma de examinar o resultado antes de gravá-lo.

Para apresentar as propostas, o AraLearn usa conteúdo estruturado: os dados indicam, por exemplo, qual texto pertence a um parágrafo ou quais alternativas compõem uma atividade. Os [contratos de conteúdo](aralearn-contract.md) definem os campos e as relações aceitos. Essa conferência técnica permite verificar se a proposta pode ser utilizada pelo sistema; examinar sua correção factual e pedagógica exige ler o material e as fontes.

A supervisão precisa ser descrita pelo controle exercido em cada fluxo. O
referencial do Ministério da Educação ([Brasil. Ministério da Educação (2026)](referencias.md#ref-mec2026iaeducacao), p. 69) distingue
*human-in-the-loop*, com decisão humana necessária antes de efeitos relevantes,
de *human-on-the-loop*, com acompanhamento e possibilidade de intervenção.
No AraLearn, a autorização delimita a produção e os pontos de revisão dão acesso
ao material para inspeção. A exigência de conteúdo revisado para estudo é uma
[política expressa do curso](explicacao-e-revisao-humana.md), separada da simples
gravação. Essa configuração determina quais efeitos dependem de revisão prévia.

## Duas formas de assistência

No curso, uma unidade apresenta uma relação ou uma atividade; uma microssequência reúne um percurso com objetivo próprio dentro de uma lição. O [modelo didático](modelo-didatico.md) explica essa organização, usada para delimitar o trabalho da assistência.

| Caminho | Onde ocorre e como se usa |
| --- | --- |
| **Assistência por IA** | Conversa aberta pelo proprietário no contexto do Estudo. É possível usar DeepSeek direto, Vercel Token Pass e OpenCode Go pela rota autenticada `/app/assistenciaGo`; o uso depende de o serviço e os modelos estarem ativos no ambiente. |
| **Model Context Protocol (MCP)** | Um cliente externo compatível descobre as tarefas de autoria e as utiliza sobre o curso, com autorização da conta. |

A conexão MCP usa credenciais e sessão próprias, distintas do login no site. Uma **credencial** permite ao serviço reconhecer o acesso autorizado; uma **sessão** conserva o contexto de uma interação.

A assistência interna prepara cada chamada para o serviço escolhido. O dispositivo chama a DeepSeek ou o Vercel AI Gateway diretamente. O OpenCode Go passa pela rota autenticada `/app/assistenciaGo`: o dispositivo envia a chave a cada chamada e a rota a repassa ao serviço sem gravá-la no servidor AraLearn. Nas conversas externas, a separação entre tarefas de autoria e modelos favorece o uso de clientes diferentes, cuja compatibilidade depende dos recursos e da autenticação disponíveis.

O catálogo conversacional cobre o ciclo dos cursos e sua disponibilização a
outras pessoas. O MCP publica 49 ferramentas. Cada tarefa recebe seu processo e
seu mandato no próprio pedido; não há perfis nem parâmetros manuais pessoais de
autoria salvos na conta. Dados de identificação pública e da foto continuam em
**Configurações → Conta**. O guia de [MCP](autoria-mcp.md) detalha a
configuração e o alcance desse canal.

## A sessão de assistência por IA

No **Estudo**, o proprietário toca em **Assistência por IA** para abrir a conversa
na unidade ou na Explicação. A visão de microssequência e a lição também abrem
uma conversa própria. Na unidade e na Explicação, outro toque no mesmo botão
fecha o painel, a leitura continua rolável e os controles de navegação da unidade
permanecem disponíveis. Ao avançar ou voltar, o painel mostra a conversa da
unidade de destino. Uma unidade sem mensagens começa com o painel vazio. A
Explicação tem uma conversa própria, comum às unidades da mesma microssequência.

Na unidade, use **Escolher trechos** para limitar a mudança a componentes
específicos ou **Acrescentar unidades à microssequência** para pedir novas
unidades ao fim da sequência. Na lição e na visão de microssequência, a seleção
múltipla permite delimitar o pedido.

A sessão progride assim:

1. a pessoa descreve o problema ou objetivo, ou faz uma pergunta breve
2. o modelo responde à discussão. Uma resposta pode esclarecer a dúvida sem proposta de alteração
3. uma reescrita literal simples de parágrafo pode aparecer já na primeira resposta, com destaque tocável e comparação entre o original e o texto proposto
4. a pessoa discute, corrige, discorda, refina a proposta ou acrescenta condições
5. quando há uma mudança solicitada em componentes ou um acréscimo, o modelo apresenta uma proposta. No painel da unidade e da Explicação, a prévia é preparada e validada automaticamente depois da proposta, sem alterar o rascunho. Na microssequência e na lição, **Preparar prévia** gera e valida o resultado por solicitação
6. **Original** e **Prévia** permitem conferir o conteúdo com o mesmo mecanismo de apresentação usado no estudo
7. **Aplicar ao rascunho** aceita o resultado conferido e o mantém no rascunho. **Confirmar e salvar** aplica e grava em seguida, e **Descartar prévia** descarta a prévia preparada
8. **Salvar proposta** grava o rascunho com a revisão original e **Descartar rascunho** restaura o original. A gravação confere a revisão esperada do curso

Cada unidade e cada Explicação guardam até oito pares de pergunta e resposta
neste dispositivo, no banco local da conta. Você pode reler o histórico mesmo
sem conexão. Para apagá-lo, toque na lixeira da conversa e confirme. A ação
vale só para a tela em que você está. O curso e as mudanças já salvas continuam
intactos. A conversa da lição e da visão de microssequência existe apenas
enquanto o diálogo está aberto.

### Escopos de escrita

A sessão pode trabalhar com estes alvos.

- composição e conteúdo da unidade de estudo, inclusive a alteração limitada aos componentes escolhidos
- conteúdo do capítulo da Explicação, inclusive correção literal de parágrafos simples e inserção, substituição, reordenação ou remoção de componentes
- acréscimo de unidades ao fim de uma microssequência, em modo explícito
- estrutura e conteúdo da microssequência didática
- criação, remoção e reordenação de microssequências no escopo da lição

Na Explicação, a prévia não pode alterar o título nem a reconciliação existente.
Quando o conteúdo muda, a reconciliação anterior deixa de acompanhar a nova
versão, porque descrevia a base examinada antes da alteração.

Na lição e na visão de microssequência, a seleção múltipla é preservada. O
alvo corrente permanece visível durante edição e prévia. Uma proposta para
microssequência não recebe autoridade sobre outra microssequência; uma proposta
para lição não altera módulos, outras lições ou dados pessoais. Uma alteração
limitada a componentes não muda os demais trechos da unidade.

Edição focal, assistência e alterações estruturais são exclusivas do
proprietário, também quando ele estuda seu próprio curso. Receber acesso privado
ou abrir um curso público permite estudar e, com conta, registrar observações;
isso não concede edição nem cria uma cópia automaticamente. Cópias próprias
existentes continuam cursos independentes sob a autoridade de seu proprietário.

Os ajustes pedagógicos, a política de componentes e a direção editorial chegam à
assistência já resolvidos para o recorte. A conversa não expõe controles para
alterá-los e o modelo não recebe autoridade para mudá-los.

## Contexto enviado

Cada envio inclui a pergunta atual e até oito mensagens anteriores da conversa
dessa tela. Cada mensagem anterior pode ocupar até 1.400 unidades de código
UTF-16, medida de texto usada pelo JavaScript. O pedido atual admite até 4.000
caracteres. Se você refinar uma mudança, o modelo também recebe a proposta ou a
prévia em discussão, com limite próprio de 96 KiB para a referência anterior.

Na unidade e na Explicação, o contexto didático abrange a microssequência
atual. Inclui a Explicação, o plano compartilhado quando existente, a ordem e o
conteúdo das unidades, com resumos dos trechos de apoio quando necessário. O
alvo da edição não é truncado.
Por exemplo, uma pergunta sobre uma alternativa pode ser respondida à luz da
Explicação sem que o modelo receba a conversa que você teve na Explicação.
Uma resposta pode esclarecer a dúvida sem sugerir mudança.

Na edição estrutural da lição, o contexto inclui as microssequências da lição
e as relações necessárias para criar, remover ou reordenar unidades.

O contexto didático tem orçamento de 96 KiB, ou 98.304 bytes. Quando o material
excede esse tamanho, o aplicativo o lê em partes contíguas de até 48 KiB e
mantém notas acumuladas com até 4.500 caracteres e 16 KiB entre as partes. O
alvo continua inteiro nessa leitura. Depois dela, o pedido principal pode usar
as notas e um índice do alvo, com identificadores de componentes e versões, sem
reenviar todo o texto. As notas servem somente à resposta em andamento e não são
gravadas no curso. Se as referências da seleção e do plano não couberem no
espaço reservado às notas, o aplicativo informa o limite e preserva o rascunho.
Um pedido completo, incluindo instruções, mensagem e esquema, tem teto de 224 KiB.

O modelo recebe somente o conteúdo descrito acima, para leitura. Identificadores
técnicos de autorização, referências de fontes, campos técnicos de endereço e
vínculo, arquivos mantidos no armazenamento, mídia bruta, credenciais e dados
pessoais externos ao recorte não entram nesse conteúdo. A chave de acesso é
enviada separadamente como credencial do serviço, conforme a seção de
configuração local. Na descoberta, o modelo também recebe o índice curto dos
componentes permitidos no recorte. Na geração e na conferência, recebe os
contratos e as regras didáticas dos componentes envolvidos.

Na DeepSeek e na Vercel, o dispositivo envia esse contexto diretamente ao serviço. No OpenCode
Go, a chamada passa pela rota autenticada `/app/assistenciaGo` do AraLearn, que a
repassa ao OpenCode Go. Os serviços podem aplicar seus próprios termos de
tratamento. A revisão humana continua necessária mesmo com essa seleção de campos,
pois o próprio conteúdo educacional pode conter dado pessoal ou informação sensível.

## Catálogo compartilhado e geração de componentes

A [biblioteca de componentes didáticos](componentes-didaticos.md) define os
formatos disponíveis, suas versões, os campos aceitos e as regras de validação.
O Estudo consulta diretamente o catálogo instalado no aplicativo. As ferramentas
MCP consultam uma cópia da mesma biblioteca no servidor. Os testes comparam
os componentes e seus contratos entre as duas cópias.

A conversa do Estudo chama a API do modelo escolhido. Ela não abre uma sessão
MCP. Cada fluxo tem instruções próprias e decide como consultar o catálogo.
Uma mudança exclusiva em uma ferramenta MCP não se propaga ao chat.

As duas vias usam o mesmo índice de repertório. Esse índice curto lista cada
componente instalado por referência completa de pacote e versão, nome, lugares
onde pode ser usado e finalidade didática, sem expor os esquemas completos. Na
conversa do Estudo, a proposta inicial expressa necessidades em linguagem comum,
como tabela, fluxograma ou resposta de escolha, com o lugar pretendido. O
aplicativo confirma as referências completas já reconhecidas e, quando faltam
referências compatíveis, consulta o índice para uma escolha deliberada. A
escolha considera a operação que o estudante precisa realizar, pode completar
a proposta com uma representação indispensável que faltava e respeita os
componentes obrigatórios e as restrições de disponibilidade do recorte.
Ilustrações decorativas não são acrescentadas, e suporte e resposta continuam
escolhas separadas.

Depois dessa escolha, o aplicativo envia ao modelo os contratos exatos dos
componentes já presentes no alvo e dos selecionados para a mudança. A geração
precisa usar essas referências, respeitar schema, slots e identidades e declarar
versões já instaladas. O resultado é validado novamente no dispositivo, é
conferido contra as necessidades e as representações obrigatórias aplicáveis, e
só então passa pelo mecanismo real de apresentação do Estudo.

A seleção, a composição e a conferência recebem o pedido atual completo dentro
do limite do modelo. O histórico anterior pode ser abreviado. Se uma leitura
independente do diagrama não conseguir determinar uma regra, a revisão recebe
essa dúvida junto com o pedido original.

Uma representação exigida para uma prática precisa estar disponível até o
corpo da tentativa vinculada. Pode mudar de unidade dentro desse intervalo.
O comentário posterior e as unidades seguintes não atendem a essa exigência.
A conferência compara o conjunto das mudanças com o material anterior.
Uma lacuna que já existia não impede outra correção. Na edição de uma lição,
cada microssequência conserva seus próprios requisitos. A posição gravada
define a ordem de estudo. Editar o conteúdo de uma unidade preserva essa posição.

Quando uma edição invalida a aplicação pedagógica de uma prática, ficam
registrados apenas os identificadores dos requisitos que ela atendia para
proteger as edições seguintes. Isso não aprova o conteúdo alterado. Uma nova
aplicação substitui esses vínculos pendentes. Para trocar a identidade ou
a função de uma prática vinculada, reveja sua aplicação na autoria.

Ao alterar um diagrama em uma unidade, microssequência ou lição, a assistência
confronta a representação com o pedido e o conteúdo original. Uma mudança
estrutural sem alteração do diagrama dispensa essa conferência adicional.

Acréscimos extensos ao fim de uma microssequência podem ser divididos em um
plano de etapas. Cada etapa produz uma unidade nova, preserva a continuidade com
as anteriores e a composição inteira é validada antes de virar prévia. A
microssequência aceita até 48 unidades no acréscimo focal. Quando uma unidade ou
a Explicação não cabe numa única resposta, a geração pode aplicar edições
parciais por componente e preservar localmente os trechos omitidos. Fora do
acréscimo por etapas, uma composição de microssequência ou lição que não cabe
numa única resposta precisa ser dividida em alvos menores.

Na geração de componentes, antes de liberar a prévia, uma conferência pede ao
modelo que leia o material proposto de modo independente, confronte as regras
extraídas dos componentes com o conteúdo de origem e relate apenas contradições
materiais, falhas de representação ou omissões centrais do pedido. Essa
conferência automatizada pode apontar erros verificáveis e orientar reparos, mas
continua sendo julgamento do modelo. Ela não comprova correção factual nem
adequação pedagógica.

Um envio pode fazer várias chamadas ao serviço, inclusive para leitura,
descoberta, planejamento e conferência. Cada chamada recebida pode consumir
cota. Na configuração atual, a discussão e a revisão independente usam até
1.200 tokens de saída por chamada. A geração de componentes admite 8.000, a
leitura por partes 1.800, o plano de acréscimos 2.400 e a escolha de referências
ou a resposta às verificações formais 420. A descoberta e a geração admitem até
duas tentativas adicionais de correção depois da primeira. Os limites de saída
são definidos por serviço e modelo. Se a conexão cair, o aplicativo aguarda a
pessoa repetir o envio. O serviço pode ter processado a chamada anterior mesmo
sem entregar a resposta.

Se a proposta continuar inválida, a sessão preserva o conteúdo corrente e
explica a falha. A validade do JSON, formato usado para descrever os
componentes, é uma das verificações. A aplicação depende também de apresentar a
prévia corretamente e da decisão da pessoa.

## Aplicação ao rascunho e concorrência

A proposta preparada para inspeção é uma candidata à alteração. A pessoa pode
refiná-la na conversa, descartá-la ou aplicá-la. Antes de mudar o rascunho, o
AraLearn verifica essa candidata com o mesmo mecanismo que apresenta a unidade
no estudo e aguarda **Aplicar ao rascunho**. Falha de geração, validação ou
apresentação preserva o conteúdo corrente. Uma candidata aceita e válida
substitui somente o rascunho do alvo; a gravação é uma operação separada e
confere a revisão esperada do curso.

Cada escrita informa a revisão esperada do curso e as versões focais
necessárias. Se outra sessão alterar o alvo entre leitura e gravação, o servidor
recusa a proposta. A candidata continua no rascunho para conferência ou descarte,
com a revisão original do pedido preservada. Atualizações de
fundo ficam suspensas durante a conversa e enquanto houver rascunho, evitando
substituir o trabalho local por conteúdo externo.

Cada escrita recebe uma identidade estável, `requestId`, para recuperar seu recibo quando a
resposta da rede se perde. Repetir a mesma identidade com conteúdo diferente é
conflito. Essa repetição segura não amplia o escopo confirmado.

Se a resposta da gravação se perder, salvar novamente confere o mesmo pedido.
Descartar nessa situação exige confirmação focal: remove o rascunho local,
mas não desfaz uma gravação que já possa ter sido concluída no curso.

Quando uma mudança confirmada pela assistência incorpora um componente que não
estava no trecho anterior, o aplicativo tenta registrar depois uma orientação
automática para futuras revisões da microssequência. A orientação deriva dos
componentes efetivamente confirmados no conteúdo, não do texto da conversa, e
lembra a função didática de cada um enquanto for pertinente ao objetivo. Ela
registra referências e finalidades do catálogo, sem copiar os dados dos
componentes.

Essa gravação é secundária e usa a revisão já confirmada do curso em uma
operação condicional por CAS, isto é, compare-and-swap. O aplicativo só atualiza
a orientação se a revisão esperada ainda for a corrente, se a orientação local
existente estiver vazia ou tiver sido criada automaticamente pela mesma regra e
se o texto couber no limite. Uma orientação autoral ou condição de pesquisa
nunca é sobrescrita. Quando a gravação não estiver disponível por causa dessas
escolhas, de mudança concorrente, de limite de tamanho ou de indisponibilidade
do serviço, a alteração principal permanece salva e a interface informa que a
orientação ficou pendente. Essa falha não repete a gravação principal nem
desfaz a decisão já confirmada.

## Autoria no cartão de curso

O cartão oferece a conversa de autoria nas contas habilitadas. Se o acesso
for retirado durante uma tarefa, a conversa deixa de estar disponível.
O material já salvo continua acessível pelas regras de estudo do curso.

Escolha **Novo curso** ou abra a conversa pelo balão do curso selecionado.
Descreva o que deseja aprender. Você pode anexar PDFs com texto e arquivos
TXT em UTF-8. O cartão mostra o que será feito e onde o trabalho vai parar.
Use o botão de informação para ler a proposta completa antes de aceitar.

Um pedido de planejamento deixa a produção das aulas para uma nova decisão.
Se você pediu apenas uma lição, as outras podem ficar no plano. Consulte
**Plano e produção** para conferir o que já está disponível.

Você pode perguntar pelo andamento sem autorizar outra etapa. Para mudar de
direção, confira a nova proposta antes de aceitar. Se a mudança for recusada,
o pedido anterior continua disponível. Use **Retomar** para continuar de onde
parou. A conversa e os rascunhos ficam neste dispositivo.

Se uma gravação perder a confirmação, confira o material salvo antes de
encerrar a tentativa. O pedido fica em pausa e as aulas salvas são preservadas.

Na engrenagem, escolha o serviço e um modelo disponível. Ao trocar o modelo, confira a cobrança e autorize novamente o envio no dispositivo. O botão de informação ao lado de **Serviço** explica o uso da chave e dos dados. A conexão pode ser compartilhada com a assistência durante o estudo. O OpenCode Go fica indisponível para a autoria enquanto as condições de uso desse canal não estiverem confirmadas.

## Serviços, configuração local e conversa

Em **Configurar IA**, o proprietário escolhe o serviço e o modelo conforme a
disponibilidade de cada ambiente e guarda a chave de cada serviço com **Guardar
configuração**. O botão de informação ao lado de **Serviço** mostra onde a
chave fica salva e como a conversa é enviada a cada provedor. O uso depende de
o serviço e os modelos estarem ativos no ambiente.

Na opção **Vercel Token Pass**, o dispositivo envia a chave, o pedido e o
contexto diretamente ao Vercel AI Gateway. O aplicativo solicita apenas a
rota Token Pass. Se a franquia acabar, a autoria fica em pausa. A chave da
Vercel permanece neste aparelho e também pode ser usada na assistência.

No **DeepSeek direto**, o dispositivo envia a chamada ao serviço com a chave no
cabeçalho. No **OpenCode Go**, o dispositivo envia a chamada à rota autenticada
`/app/assistenciaGo` do AraLearn, com a chave em cada requisição. A chave e a
conversa passam pelo servidor do AraLearn a cada envio; a rota repassa a chamada
ao OpenCode Go e não grava a chave no servidor AraLearn. O uso desta rota
depende de ativação do serviço e dos modelos no ambiente.

A escolha de serviço e modelo é local, por conta e dispositivo. Se você
usar a chave apenas no aparelho, ela é cifrada com Web Crypto e guardada
no IndexedDB da conta. A chave criptográfica que a protege é não exportável e
permanece no mesmo dispositivo. Essa proteção evita a leitura direta do valor
guardado, mas um script malicioso executado na mesma origem ainda pode usar a
capacidade de decifração enquanto a página está aberta.

O proprietário pode remover a chave de um serviço individualmente com **Apagar
chave deste dispositivo**. Sair normalmente mantém a configuração local.
**Remover dados deste dispositivo** ou **Sair e remover dados deste dispositivo**
apaga o IndexedDB da conta, incluindo a chave local.

Na conversa do curso, abra a engrenagem para configurar o DeepSeek.
Ao marcar **Guardar a chave na minha conta** e salvar, você poderá usar a mesma
chave ao entrar em outro dispositivo, tanto para a assistência como para a
autoria. O servidor entrega essa chave à sessão autenticada do aplicativo.
Autorize separadamente o envio e o consumo de autoria em cada aparelho.
**Apagar chave da conta** impede que novas sessões a recuperem. Revogue a
chave no provedor para interromper o uso também nas sessões já abertas.

Fechar o painel ou mudar de unidade interrompe a espera e ignora respostas
tardias. Cada chamada já recebida pelo serviço pode consumir cota, inclusive nas
etapas auxiliares de leitura e conferência. Perguntas em digitação e prévias
pendentes podem ser retomadas temporariamente na mesma sessão. A prévia exige a
mesma revisão do curso. Recarregar o aplicativo descarta essas edições ainda não
salvas. O histórico local das conversas concluídas permanece até sua exclusão ou
a remoção dos dados da conta neste dispositivo. O histórico não é sincronizado
entre aparelhos.

A configuração atende à autoria e à assistência no Estudo. A
voz Gemini e o MCP mantêm suas próprias credenciais e regras.

Consulte a documentação oficial do
[OpenCode Go](https://opencode.ai/docs/console/go/) e da
[API DeepSeek](https://api-docs.deepseek.com/) para conhecer os serviços e seus
termos. A permanência local da configuração não altera a validade da chave no
serviço. Testes automatizados usam respostas simuladas, sem custo. A
interoperabilidade com uma conta e um modelo reais exige verificação à parte,
com credencial autorizada e limite de consumo definido, e não é demonstrada por
respostas simuladas.

## MCP

O MCP expõe as 49 tarefas do catálogo como ferramentas de autoria. O assistente
consulta o estado salvo, prepara o trabalho autorizado e o grava por operações
que distinguem leitura e escrita. A produção das unidades de estudo a partir do
planejamento é chamada de materialização. O proprietário também pode editar
diretamente os textos de uma unidade ou da explicação no **Estudo**.

O assistente localiza objetos por título, posição ou referência humana. O serviço identifica o item e verifica se ele mudou desde a leitura. Essa conferência protege a gravação sem exigir que a pessoa autora construa identificadores internos ou versões do banco.

As respostas do MCP também têm orçamento local. Cada resultado tem teto de
500 KiB e cada página de contexto é limitada a 12.000 caracteres e 16 KiB.
Um contexto maior é recuperado por fragmentos JSON contíguos em chamadas
seguintes, sem resumo nem truncamento. O índice de componentes é paginado em
oito entradas, e o cliente deve percorrer as continuações antes de considerar
uma leitura completa.

O MCP usa OAuth 2.1. Esse mecanismo permite autorizar o cliente sem lhe entregar
a senha da conta, e o protocolo oferece descoberta de ferramentas. O MCP chega
ao mesmo curso e obedece à mesma autorização do aplicativo. A [Autoria pelo
MCP](autoria-mcp.md) desenvolve o protocolo e o transporte.

## Planejamento, fontes e revisão

O [guia da pessoa autora](guia-professor-autor.md) acompanha as decisões do
planejamento à produção, incluindo as bases explicativas e suas fontes. O
[guia por conversa](criar-cursos-pelo-chat.md) mostra como pedir, inspecionar e
ajustar o trabalho com um assistente externo.

Aprovar o mapa confirma a organização salva que foi inspecionada. Autorizar
produção delimita o que o assistente pode fazer. Declarar revisão registra uma
decisão humana sobre conteúdo já salvo. Uma autorização de continuidade vale
até o limite combinado; a declaração de inspeção depende de a pessoa examinar
o resultado e expressar essa decisão.

A configuração também distingue o que se deseja do que foi realizado. A **intenção corrente** orienta o próximo trabalho; a **configuração aplicada** registra as escolhas usadas na produção de uma unidade. No automático, o assistente escolhe valores conforme conteúdo e público e registra o motivo. Valores fixados no curso e condições de pesquisa prevalecem. O [desenho instrucional parametrizado](desenho-instrucional-parametrizado.md) explica a relação entre essas escolhas e o [processo por tarefa](parametros-de-autoria.md) descreve o mandato de cada chamada.

Na assistência interna, o aplicativo lê a configuração do recorte na mesma versão do conteúdo original. Ele não preenche valores pendentes nem resolve por conta própria a herança, isto é, a escolha vinda de um nível mais amplo do curso. Se a versão mudou, pede sincronização e reabertura para que conteúdo e configuração sejam examinados juntos. Um conflito de configuração precisa ser resolvido antes da proposta de edição.

No MCP, fontes e âncoras — localizações dos trechos utilizados — ficam no curso com os [vínculos que registram seu uso](fontes-e-citacoes.md). Um arquivo anexado à conversa só se torna uma fonte persistente quando essa intenção estiver clara. Em outra sessão, o assistente retoma o trabalho pela leitura da fonte cadastrada e de seus vínculos.

No MCP, uma correção começa pela leitura do alvo, das observações e dos pontos do curso afetados. Depois da alteração autorizada, a releitura confere o conteúdo salvo e quais observações foram efetivamente atendidas. A [recuperação da mesma tentativa](auditoria-de-conformidade-instrucional.md#aplicação-e-reinspeção) permite conferir uma resposta perdida antes de outra gravação. A declaração humana de revisão permanece uma decisão separada.

Na conversa interna do Estudo, a correção altera apenas o conteúdo autorizado
do alvo. Ela não trata observações, não registra declaração de revisão nem
aprova conteúdo, e essas decisões continuam em fluxos próprios.

## Verificação técnica e avaliação educacional

Os contratos verificam a integridade técnica, a autorização e a correspondência
entre referências. A validação de schema, a conferência de referências e o teste
de apresentação verificam condições técnicas. Mesmo a leitura independente
feita pelo modelo está sujeita a erro e não certifica verdade nem qualidade
pedagógica. A correção factual e pedagógica depende da inspeção do conteúdo e
das fontes, e os efeitos sobre a aprendizagem dependem de investigação com
pessoas. Recomendações de interação humano-IA ressaltam visibilidade,
controle e possibilidade de correção
([Amershi et al. (2019)](referencias.md#ref-amershi2019humanai)). Num estudo de
decisão assistida por IA, intervenções que forçavam reflexão reduziram
dependência excessiva, mas acrescentaram custo. Esse resultado ajuda a formular
hipóteses para a autoria educacional, que precisam ser avaliadas no próprio
contexto
([Buçinca et al. (2021)](referencias.md#ref-bucinca2021overreliance)). No uso
educacional de modelos generativos, a responsabilidade factual e pedagógica permanece humana
([UNESCO (2023)](referencias.md#ref-unesco2023genai)).

Consulte [Criar cursos pelo chat](criar-cursos-pelo-chat.md) para o percurso
conversacional e [Fluxos, instruções e contratos](fluxos-prompts-e-contratos.md)
para a relação entre intenção, confirmação e escrita estruturada.

<!-- referências locais: início -->

## Referências

- [Amershi et al. (2019)](referencias.md#ref-amershi2019humanai): Saleema Amershi; Dan Weld; Mihaela Vorvoreanu; Adam Fourney; Besmira Nushi; Penny Collisson; Jina Suh; Shamsi Iqbal; Paul N. Bennett; Kori Inkpen; Jaime Teevan; Ruth Kikin-Gil; Eric Horvitz (2019). **Guidelines for Human-AI Interaction.** In: *Proceedings of the 2019 CHI Conference on Human Factors in Computing Systems*, p. 1–13.
- [Brasil. Ministério da Educação (2026)](referencias.md#ref-mec2026iaeducacao): Brasil. Ministério da Educação (2026). **Referencial para Desenvolvimento e Uso Responsáveis de Inteligência Artificial na Educação.** Ministério da Educação.
- [Buçinca et al. (2021)](referencias.md#ref-bucinca2021overreliance): Zana Buçinca; Maja Barbara Malaya; Krzysztof Z. Gajos (2021). **To Trust or to Think: Cognitive Forcing Functions Can Reduce Overreliance on AI in AI-Assisted Decision-Making.** *Proceedings of the ACM on Human-Computer Interaction*, 5(CSCW1), p. 1–21.
- [UNESCO (2023)](referencias.md#ref-unesco2023genai): UNESCO (2023). **Guidance for Generative AI in Education and Research.** UNESCO.

<!-- referências locais: fim -->
