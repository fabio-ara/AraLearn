# Áudio no estudo

O áudio pode integrar uma unidade ou a
[explicação compartilhada](explicacao-e-revisao-humana.md). Sua função depende
da tarefa: ouvir um exemplo, reconhecer um som ou acompanhar uma explicação.
Abra o ícone da ferramenta para escolher uma faixa, controlar sua reprodução e
consultar a alternativa textual disponível.

O estudo utiliza gravações guardadas no curso. Durante a preparação, a autoria
também pode ensaiar a leitura de um texto com a voz do dispositivo. Para
disponibilizar o curso a outras pessoas ou gravar novas unidades pelo fluxo de
autoria, cada faixa precisa de um arquivo incorporado. A pessoa autora ouve a
gravação para conferir pronúncia, ritmo e adequação à tarefa; o sistema verifica
o formato e a integridade do arquivo.

| Escolha | Quando é útil | O que considerar |
| --- | --- | --- |
| Voz do dispositivo | Ensaiar a leitura de um texto durante a autoria | A voz e o idioma disponíveis variam entre aparelhos; uma voz pode usar serviço remoto. |
| Arquivo guardado | Oferecer uma gravação conferida pela autoria | A reprodução depende do acesso autorizado ao arquivo e de sua transferência pela rede. |
| Geração por serviço | Preparar uma gravação a partir de texto | Exige envio autorizado, credencial e cota do serviço; a autoria precisa ouvir o resultado. |

## Voz do dispositivo

Em **Ações deste curso**, opção **Áudio do curso**, na aba **Configuração**, o proprietário escolhe idioma, velocidade e voz preferida. A lista vem do dispositivo e pode variar entre navegadores. Se a voz escolhida não estiver disponível ou não corresponder ao idioma, o aplicativo pede que a escolha seja revista. Quando não há uma voz definida, procura uma opção local compatível.

Uma voz local realiza a síntese no dispositivo. Uma voz remota envia o texto a um serviço e depende de conexão. Para usá-la, o curso precisa permitir essa opção e a ferramenta pede autorização de quem escuta, identificando a voz. Depois de autorizar, use **Reproduzir** para iniciar a fala. Essa autorização termina ao fechar a ferramenta.

A velocidade aceita de 0,25 a 2 vezes o ritmo normal. O mecanismo de voz pode impor seus próprios limites. Fechar a ferramenta ou iniciar outra faixa encerra a reprodução anterior. A fala local pode funcionar sem rede quando a voz e a configuração necessárias já estão disponíveis.

Na voz nativa, o tempo decorrido depende dos eventos informados pelo navegador.
A duração permanece desconhecida durante a fala; um evento de término com tempo
válido pode informar a duração dessa execução. Escolher um ponto de reprodução
na faixa, operação chamada de busca ou *seek*, só está disponível para arquivos
com duração conhecida. Uma nova fala pode usar outra voz ou velocidade e começa
com duração novamente desconhecida. Esse ensaio prepara a gravação exigida para
entrega.

## Arquivos e alternativas

Em **Ações deste curso**, opção **Áudio do curso → Enviar áudio**, escolha o arquivo, confira a prévia e use **Guardar áudio**. Depois, a faixa fica disponível para compor a unidade ou a explicação. Uma ferramenta pode reunir várias faixas com nomes e idiomas diferentes.

O exemplo técnico do catálogo corresponde a uma [gravação incluída nos testes](../tests/fixtures/audio/README.md).
Para experimentá-lo em um curso, guarde esse arquivo primeiro e use a referência
devolvida pelo sistema. O exemplo em JSON descreve a faixa; a gravação precisa
estar na biblioteca para que possa ser reproduzida.

Os formatos aceitos são WAV com PCM inteiro, que guarda amostras de som sem compressão, e MP3, que usa compressão. O limite é de 20 MiB por arquivo e 64 MiB para o conjunto de documentos em formato PDF e arquivos de áudio do curso. Um MiB equivale a 1.048.576 bytes, unidade usada nesses limites.

O autor prepara a alternativa textual de cada faixa conforme a tarefa:

| Disponibilidade | Comportamento |
| --- | --- |
| **Sempre** | O texto acompanha a faixa desde a abertura. |
| **Por escolha** | Aparece quando o estudante solicita. |
| **Após responder** | Fica disponível depois da resposta ou do retorno da prática. |

Em uma tarefa de escuta, o nome da faixa identifica o material sem antecipar a resposta. A alternativa textual precisa permitir compreender ou realizar uma tarefa equivalente; sua adequação depende do conteúdo preparado pela autoria. Na edição, o proprietário pode consultar e corrigir esses textos.

A reprodução de arquivos usa o elemento HTML `<audio>` e seus metadados para
pausar, percorrer a faixa, mostrar duração e ajustar a velocidade. A escolha de
um ponto da faixa fica disponível quando sua duração é conhecida. Se um arquivo
não puder ser reproduzido, a ferramenta informa a falha. O recebimento confere
tipo, tamanho e SHA-256, uma impressão digital dos dados usada para verificar a
integridade do arquivo, antes de entregá-lo ao navegador. Para remover um áudio
ainda utilizado, substitua ou retire primeiro seu vínculo com o conteúdo.
Consulte o [HTML Standard, mídia](https://html.spec.whatwg.org/multipage/media.html)
para o funcionamento desse elemento no navegador.

## Acesso e uso sem conexão

Num curso privado, o proprietário consulta a biblioteca inteira. Uma pessoa com acesso compartilhado recebe somente os arquivos associados ao conteúdo que está autorizada a abrir. Para visitantes de um curso público, o áudio também precisa estar associado ao conteúdo e ter sua disponibilidade pública autorizada. Tornar o curso público disponibiliza os arquivos por padrão, preservando restrições explícitas aplicáveis. A biblioteca autoral e as gravações sem associação ao conteúdo de estudo permanecem fora da leitura dos visitantes.

Cada abertura de um arquivo confirma o acesso pela rede. Depois de recebido, ele pode continuar tocando enquanto a ferramenta está aberta. Esse armazenamento dura durante o uso e fica separado da cópia permanente de conteúdo disponível sem conexão. Uma falha de reprodução é informada, preservando a escolha do arquivo em vez de acionar outro serviço de voz. A voz local usada na preparação pode funcionar sem rede nas condições explicadas acima.

Revogar acesso impede novas autorizações; os dados já recebidos permanecem no dispositivo de quem os obteve. Os mecanismos e limites de autorização estão descritos em [Privacidade](privacidade.md).

## Gerar e guardar com Gemini

Na aba **Gerar voz** de **Áudio do curso**, o proprietário utiliza o serviço Gemini configurado no aplicativo. Informe o texto, escolha uma voz, forneça a credencial temporária e autorize o envio e o consumo da sua cota. A credencial permanece somente na sessão. A geração é uma ação própria: abrir uma unidade ou reproduzir uma faixa existente utiliza o conteúdo já preparado.

Ouça o resultado antes de guardar. Pronúncia, sotaque e ritmo podem precisar de
ajuste, sobretudo em conteúdo especializado. Confira as condições do idioma e
da voz na [documentação de geração de fala](https://ai.google.dev/gemini-api/docs/speech-generation)
e examine a gravação da tarefa concreta.

A interface gera a gravação em ritmo normal; a velocidade configurada no curso é aplicada ao reproduzi-la. Para textos longos, divida a gravação por partes que façam sentido na aprendizagem. O aplicativo aceita até 16 mil caracteres por fala e exige ajustar textos maiores antes do envio; o serviço também tem seus próprios limites.

Se a resposta da geração se perder, outro pedido pode produzir outra cobrança e outro arquivo. Por isso, a repetição dessa geração depende de nova decisão. Se o arquivo já chegou e somente o envio ao curso ficou pendente, a recuperação reutiliza o mesmo conteúdo recebido. Cancelar a espera interrompe o acompanhamento no aplicativo; o fornecedor pode já ter recebido o pedido.

## Custo, privacidade e disponibilidade

A geração de fala a partir de texto, chamada de *text-to-speech* (TTS), usa a
cota da conta informada na geração. Antes de gerar, confira a disponibilidade
do modelo `gemini-2.5-flash-preview-tts`, os
[preços](https://ai.google.dev/gemini-api/docs/pricing) e os
[limites do projeto](https://ai.google.dev/gemini-api/docs/rate-limits).
Esse é o identificador fixado na implementação do AraLearn. A oferta atual do
fornecedor pode apresentar outros modelos; utilizá-los exige atualizar e
verificar a integração.

Tokens são as unidades de processamento usadas pelo serviço. A relação entre
tokens, caracteres e duração varia com o conteúdo, por isso uma estimativa de
custo precisa considerar o modelo e os dados efetivamente processados.

Os [termos da Gemini API](https://ai.google.dev/gemini-api/terms) distinguem o
tratamento de dados conforme o serviço e a região. Nas condições gerais de uso
gratuito, admitem melhoria de produtos e análise por revisores humanos; por
isso, reservam esse uso a conteúdo sem dados pessoais, confidenciais ou
sensíveis. Para serviços pagos, estabelecem tratamento próprio e retenção
limitada ligada à segurança. Há condições específicas para o Espaço Econômico
Europeu, a Suíça e o Reino Unido. Confira as regras da conta e da região antes
de autorizar o envio na interface.

O identificador implementado pertence à linha de prévia do fornecedor. Se a
oferta mudar ou o modelo ficar indisponível, o pedido pode falhar até que a
integração seja atualizada. Consulte a
[política de descontinuação](https://ai.google.dev/gemini-api/docs/deprecations).

## Arquivo exigido para entrega

As regras de validação verificam as faixas ao tornar um curso público, ao
compartilhar seu conteúdo e ao salvar unidades novas ou alteradas pela
materialização. **Materialização** é a gravação coordenada das unidades e de seus
registros de autoria, descrita em [Fluxos, instruções e contratos](fluxos-prompts-e-contratos.md).
Nesses três casos, cada faixa de áudio precisa ser `kind: "file"`, apontar para
mídia ativa do mesmo curso e coincidir em tipo, tamanho e hash. Um curso público
também precisa permitir a entrega pública dos arquivos. Uma síntese nativa ou
um arquivo ausente impede concluir a operação até que uma gravação válida seja
associada à faixa.

A biblioteca continua privada e separada do conteúdo até uma faixa referenciá-la.
Se houver falha de reprodução, a alternativa textual oferece o caminho de acesso
preparado pela autoria.

## Referência de implementação

Reproduzir uma voz do dispositivo e transferir uma gravação são operações
diferentes. A primeira depende da voz disponível naquele ambiente; a segunda
utiliza um arquivo cuja identidade e autorização precisam ser conferidas.

### Síntese pelo navegador

A [Web Speech API](https://webaudio.github.io/web-speech-api/#tts-section) é o recurso pelo qual o navegador oferece síntese de voz. Ela reproduz a fala, mas não oferece uma operação para exportar as amostras como arquivo. O campo `localService`, informado pelo navegador, identifica se a voz é local. A autoria confere a pronúncia pela escuta; a disponibilidade em outro aparelho depende das vozes instaladas nesse ambiente.

### Integridade e transferência dos arquivos

O servidor confere o arquivo recebido e a autorização para guardá-lo. Também
registra seu tamanho, formato e **hash**, resumo calculado que permite verificar
se os mesmos dados binários, ou bytes, chegaram ao armazenamento. O curso
referencia a identidade do áudio; o endereço interno permanece no serviço.

Na reprodução, o aplicativo confere o arquivo e cria um objeto em memória, chamado **Blob**, para disponibilizar seus bytes ao navegador. O endereço local desse objeto é liberado ao terminar o uso. Mesmo um arquivo com estrutura aceita pode falhar no decodificador de um navegador, que transforma os dados em som; a ferramenta informa essa situação e permite tentar novamente.

O endereço autorizado de download dura 60 segundos. Uma autorização já emitida conserva essa janela até expirar, mesmo depois de uma revogação. Veja [Acesso a arquivos no Storage](https://supabase.com/docs/guides/storage/serving/downloads).

Um envio interrompido é recuperado com o mesmo pedido e os mesmos bytes. Preparações de envio expiram depois de dez minutos; a consulta à biblioteca permite limpar objetos incompletos vencidos antes de nova tentativa. O contrato de transferência pelos clientes está em [Autoria por MCP](autoria-mcp.md), [Actions/OpenAPI](autoria-actions.md) e [Contrato de conteúdo](aralearn-contract.md).

### Adaptador de geração

O adaptador converte o pedido do AraLearn para o serviço externo e recebe a gravação. A implementação usa `gemini-2.5-flash-preview-tts` e uma das 30 vozes cadastradas. Utilizar outra oferta do fornecedor exige atualizar essa integração. A [documentação de geração de fala](https://ai.google.dev/gemini-api/docs/speech-generation) apresenta as condições do serviço.

O [adaptador implementado](../src/generation/providers/geminiSpeechProvider.js)
aceita PCM mono de 16 bits a 24 kHz: um canal de som com 24 mil amostras por
segundo e 16 bits por amostra. Ele organiza essas amostras como WAV, verifica a
estrutura e calcula o hash antes de oferecer o arquivo para ser guardado. Uma
resposta com formato incompatível produz erro e exige conferir a integração com
a API de fala.

O adaptador aceita uma instrução de ritmo para consumidores que a solicitem explicitamente. Ela orienta o modelo, cuja duração efetiva depende da gravação produzida. A interface aplica o ajuste somente na velocidade de reprodução, evitando sua aplicação também durante a geração.

O limite local de 16 mil caracteres convive com os limites remotos do modelo e
da conta. Como o serviço mede entrada e saída segundo suas próprias unidades,
um texto aceito pelo aplicativo ainda pode exceder a capacidade remota. A
[documentação de modelos](https://ai.google.dev/gemini-api/docs/models) permite
conferir a oferta vigente antes de planejar gravações extensas.

Testes com respostas sintéticas verificam formato, integridade e recuperação sem consumir um serviço real. A qualidade da voz, a cota da conta e a integração paga dependem de uma execução real autorizada e da escuta do resultado.
