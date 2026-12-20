# Aplicativo Android do AraLearn

Site e Android compartilham uma única aplicação web. No Android, ela é empacotada numa [`WebView`](https://developer.android.com/develop/ui/views/layout/webapps/webview), componente nativo que exibe e executa o mesmo código JavaScript do site. O código comum mantém as regras de autenticação, estudo, persistência e sincronização alinhadas nos dois ambientes.

## Como o aplicativo é composto

O APK, arquivo usado para instalar o aplicativo no Android, reúne duas camadas. A camada nativa abre a `WebView`, recebe o retorno da autenticação, restringe a navegação e hospeda os arquivos locais. Também abre o seletor de documentos do sistema para salvar exportações e encaminha o botão Voltar à interface web.

A aplicação web executa a interface e acessa o [Supabase](../docs/supabase.md), serviço que fornece banco de dados, autenticação e funções remotas. A cópia de estudo fica no IndexedDB, armazenamento estruturado oferecido pela `WebView`. Progresso, marcas para rever e observações pendentes possuem filas próprias para sincronização.

Os arquivos são servidos por [`WebViewAssetLoader`](https://developer.android.com/reference/androidx/webkit/WebViewAssetLoader) na origem interna `https://appassets.androidplatform.net`. Uma origem HTTPS estável permite que a sessão e o IndexedDB sobrevivam ao fechamento do aplicativo, mantendo restrito o acesso a arquivos do aparelho.

O APK contém a aplicação, e o serviço remoto fornece o catálogo e o conteúdo dos cursos. Depois que um curso é carregado, sua cópia local e o estado de estudo podem ser usados sem conexão. No modo automático, as filas voltam a ser enviadas quando o serviço fica disponível; no manual, aguardam a ação de sincronizar. Essa preferência pertence ao dispositivo. A interface principal é **Estudo**, com o seletor **Estudo / Perfil**; **Perfil** é uma página reservada, sem coleta. O menu **Ações deste curso** abre compartilhamento, fontes e arquivos, áudio, cópia, progresso e ciclo de vida, e o proprietário pode editar diretamente textos de unidades e da explicação.

Documentos e arquivos de áudio são autorizados a cada abertura e ficam fora da cópia persistente do curso. A edição direta de unidades e da explicação e as tarefas de criação conduzidas por MCP ou Actions exigem conexão. Visitantes podem abrir cursos públicos e conservar seu progresso local. Uma conta permite sincronizar o estado pessoal e receber acesso a cursos compartilhados.

## Limites de segurança

O aplicativo solicita somente a permissão Android `INTERNET`. A camada nativa:

- habilita JavaScript, o armazenamento DOM e o banco local da `WebView`;
- bloqueia acesso a `file://` e acesso universal entre origens;
- rejeita conteúdo misto na versão de publicação;
- abre links HTTP(S), telefone e e-mail em aplicativos externos;
- rejeita esquemas de navegação não autorizados e navegação externa em subframes;
- desabilita o backup Android, evitando exportar sessão e cópia local.

A [configuração de segurança de rede do Android](https://developer.android.com/privacy-and-security/security-config) permite HTTP sem criptografia apenas para `10.0.2.2`, `127.0.0.1` e `localhost`. Esse arquivo XML é compartilhado pelos dois tipos de compilação. Na publicação, a `WebView` bloqueia [conteúdo misto](https://developer.android.com/reference/android/webkit/WebSettings#MIXED_CONTENT_NEVER_ALLOW), isto é, conteúdo sem criptografia dentro da aplicação servida por HTTPS. O empacotamento também exige uma URL Supabase HTTPS. Na depuração, a `WebView` permite a conexão com o serviço local.

A interface de exportação entre as camadas web e nativa aceita somente texto CSV ou JSON, com nome de arquivo restrito e até 32 MiB em UTF-8. O nativo também envia à aplicação o evento de Voltar: primeiro fecha diálogos e painéis, depois sai do Perfil reservado, em seguida retorna no percurso de Estudo e, quando não há mais histórico, confirma o envio das operações locais antes de encerrar o app. CSV representa dados tabulares em texto; JSON representa dados estruturados. Um MiB equivale a 1.048.576 bytes. O destino é escolhido no seletor de documentos do Android, mantendo restrito o acesso ao armazenamento.

Enquanto o seletor está aberto, o texto permanece em arquivo temporário privado e pode ser retomado se o sistema recriar o processo. O arquivo temporário é apagado ao cancelar ou concluir a gravação. Mudanças usuais de orientação preservam também um seletor de documento em formato PDF ou de foto de perfil que já esteja aberto.

Somente a URL pública do projeto Supabase e sua chave publicável entram no artefato. Chaves administrativas, senhas do banco e chaves `service_role` não pertencem ao APK; o processo de montagem rejeita uma chave com aparência de segredo administrativo.

## Pré-requisitos

Para gerar um APK, são necessárias as ferramentas JavaScript e os conjuntos de desenvolvimento Java (JDK) e Android (SDK). Instale:

- [Node.js 22](https://nodejs.org/en/download), versão usada na integração contínua;
- [JDK 17](https://developer.android.com/build/jdks);
- [Android SDK com API 36](https://developer.android.com/studio/intro/update#sdk-manager);
- dependências JavaScript, por meio de `npm ci` na raiz do repositório.

O Gradle coordena a compilação e o empacotamento. Seu inicializador, Gradle Wrapper, já está versionado e determina a versão usada pelo projeto. O aplicativo é compatível com Android a partir da API 24; compilação e alvo da plataforma usam a API 36, conforme `app/build.gradle.kts`.

Os comandos npm deste guia chamam scripts PowerShell que usam `gradlew.bat`, portanto pressupõem Windows. Em Linux ou macOS, configure as mesmas variáveis, entre em `android/` e execute `./gradlew :app:assembleDebug --no-daemon` ou `./gradlew :app:assembleRelease --no-daemon`. Nessa chamada direta, o Gradle prepara os arquivos web. A compilação de publicação exige URL e chave publicável; a de depuração pode gerar somente a interface empacotada sem essa configuração. A recuperação automática da configuração publicada pertence ao script PowerShell de publicação.

## Configurar o serviço remoto

### Pré-condição

Tenha a URL do projeto Supabase e a chave publicável desse projeto. Essas informações identificam o serviço público. As operações permitidas continuam sujeitas à autenticação e às regras de acesso do servidor.

### Passos

No PowerShell, na raiz do repositório:

```powershell
$env:ARALEARN_SUPABASE_URL = "https://<project-ref>.supabase.co"
$env:ARALEARN_SUPABASE_PUBLISHABLE_KEY = "<publishable-key>"
```

No painel do Supabase, adicione o retorno móvel a **Authentication > URL Configuration > Redirect URLs**:

```text
aralearn://auth/callback
```

### Resultado esperado

A compilação escreve essas duas informações em `runtime-config.js`. Ao iniciar, o aplicativo consegue abrir a autenticação e acessar o serviço configurado.

A assistência por IA usa no APK o mesmo fluxo do site: a pessoa escolhe OpenAI, Gemini ou DeepSeek e fornece uma chave mantida somente na memória da sessão. A chamada segue diretamente para o provedor; a chave não é salva no dispositivo.

### Uso local e sem conexão

No emulador Android, `http://10.0.2.2:54321` alcança o Supabase executado na máquina hospedeira. HTTP é aceito apenas na compilação de depuração e somente para `10.0.2.2`, `127.0.0.1` ou `localhost`. Em aparelho físico, use um endereço HTTPS acessível ao aparelho. A versão de publicação exige HTTPS.

Uma compilação de depuração sem configuração pública serve para inspecionar o artefato. A autenticação e a consulta de cursos exigem URL e chave publicável; na ausência delas, a compilação permanece limitada à interface empacotada.

## Gerar um APK de depuração

### Pré-condição

Conclua os pré-requisitos. Configure o Supabase para testar o fluxo completo.

### Passos

Na raiz do repositório:

```powershell
npm run android:debug
```

O comando equivale a executar o Gradle Wrapper com `:app:assembleDebug --no-daemon`, depois de preparar a aplicação web.

### Resultado esperado

O arquivo é criado em:

```text
android/app/build/outputs/apk/debug/app-debug.apk
```

### Recuperação

Se o Gradle não localizar Java, confirme `java -version` e aponte `JAVA_HOME` para um JDK 17. Se o Android SDK não for encontrado, configure `sdk.dir` em `android/local.properties` ou a variável reconhecida pelo Android Gradle Plugin. Se o APK abrir apenas a tela de configuração, confira as duas variáveis públicas e gere novamente o artefato.

## Gerar um APK de publicação

Um APK de publicação precisa de configuração HTTPS e [assinatura](https://developer.android.com/studio/publish/app-signing). A assinatura identifica a chave usada para publicar o aplicativo. Para instalar uma atualização sobre uma versão existente, é necessário conservar a chave que assinou essa instalação.

### Pré-condição

Informe um arquivo de assinatura próprio pelas quatro variáveis abaixo. Para atualizar uma instalação existente, use a chave que a assinou.

```powershell
$env:ARALEARN_ANDROID_KEYSTORE_PATH = "C:\caminho\chave.jks"
$env:ARALEARN_ANDROID_KEYSTORE_PASSWORD = "<senha>"
$env:ARALEARN_ANDROID_KEY_ALIAS = "<alias>"
$env:ARALEARN_ANDROID_KEY_PASSWORD = "<senha-da-chave>"
```

As quatro informações formam uma única configuração e precisam estar completas. O script local possui uma alternativa histórica: se a configuração informada estiver incompleta ou o arquivo estiver indisponível, ele pode usar `%USERPROFILE%\.android\debug.keystore`, quando esse arquivo existir. Nesse caso, descarta as variáveis de assinatura da chamada antes de invocar o Gradle. Confirme o certificado do APK produzido para saber qual chave foi usada. A promoção automatizada exige configuração explícita e recusa essa alternativa.

### Passos

```powershell
npm run android:release
```

Quando faltar a URL ou a chave pública no ambiente, o script tenta completar os valores ausentes com a configuração publicada em `https://fabio-ara.github.io/AraLearn/runtime-config.js`. Uma configuração explícita completa sempre prevalece. Ao usar outro projeto, informe os dois valores para preservar a correspondência entre URL e chave. A promoção automatizada exige ambos explicitamente, vinculados à candidata validada.

### Resultado esperado

```text
android/app/build/outputs/apk/release/app-release.apk
```

### Recuperação

Se a compilação informar ausência de assinatura, confira o caminho do arquivo, o alias e as quatro variáveis. Se recusar a URL, use HTTPS. Se recusar a chave, substitua-a pela chave publicável do projeto; nunca contorne a verificação com uma credencial administrativa.

## Autenticação móvel

O login usa `aralearn://auth/callback` para devolver um código temporário. O fluxo [PKCE](../docs/supabase.md) vincula esse código ao dispositivo que iniciou o login por meio de um verificador guardado no IndexedDB. A tela nativa que recebe o retorno — uma *Activity* Android — encaminha a consulta e o fragmento ao aplicativo interno. A validação no cliente web aceita o fluxo com código e rejeita credenciais de acesso ou renovação entregues diretamente pelo retorno.

O esquema personalizado é adequado ao ambiente atual, mas outro aplicativo pode registrar o mesmo esquema e interromper o retorno. Uma distribuição em larga escala deve preferir um [Android App Link](https://developer.android.com/training/app-links) HTTPS verificado em domínio controlado, com o endereço de retorno correspondente configurado no Supabase.

## Verificar o artefato

### Pré-condição

Gere o APK de depuração ou publicação.

### Passos

```powershell
$apk = "android/app/build/outputs/apk/debug/app-debug.apk"
tar -tf $apk | Select-String -Pattern "embedded-courses|seed-course|catalog.*json|fixture"
```

Execute também:

```powershell
pwsh -NoProfile -File .\scripts\verifyDeploymentArtifacts.ps1 -Target Android
```

### Resultado esperado

A pesquisa dentro do APK não produz resultado. O verificador confirma manifesto, restrições da `WebView`, ausência de SDK Supabase nativo e regras de preparação do artefato.

## Verificação automatizada de instalação e atualização

Na atualização de uma instalação antiga, a WebView pode ter um banco de visitante incompatível. Se houver apenas chaves de catálogo e navegação, a abertura separa o armazenamento anterior e cria o atual na mesma transação do IndexedDB. O Estudo avisa que os dados anteriores continuam no dispositivo. O aplicativo não interpreta esses valores nem os envia ao servidor. A preferência de tema fica disponível em Configurações. Quando um banco incompatível pertence a uma conta ou contém outros dados, inclusive trabalho pendente, a abertura é interrompida com um aviso e o banco permanece intacto.

Uma atualização precisa ser reconhecida como continuação do aplicativo instalado e preservar suas preferências. Antes da publicação, o teste automatizado instala o APK candidato do zero e também sobre a versão pública 0.0.67, código 213. A versão candidata vem do manifesto aprovado e precisa avançar em relação a essa base. O teste confere a identidade do pacote e da assinatura, as versões, a impressão digital SHA-256 e o identificador atribuído à instalação pelo Android.

A impressão digital SHA-256 é calculada a partir dos bytes do arquivo e permite conferir sua identidade. O script `scripts/androidNativeGate.py` usa um emulador descartável. O conjunto de ferramentas Android (SDK) e suas licenças precisam estar disponíveis; o script mantém a entrada padrão fechada e verifica que não houve alteração de licenças. A execução Linux exige aceleração de virtualização KVM. A ausência dessa aceleração interrompe o ensaio.

A aplicação consulta a configuração pública antes do isolamento de rede, sem conta ou curso. As ações são localizadas pela hierarquia nativa de controles. Na candidata, o tema fica em **Configurações → Aparência**; na versão base, em **Conta e aparência**. O teste escolhe o tema escuro na base, encerra o processo e o reabre antes de atualizar. A preferência precisa sobreviver à atualização e à reinstalação com `-r`, que preserva os dados existentes, antes de qualquer nova escolha. Na instalação limpa, a preferência é escolhida e verificada na própria candidata.

Esse ensaio verifica instalação e preferências. As jornadas com dispositivo físico, cursos e sessão autenticada continuam separadas. A vinculação entre o APK testado, as capturas e os artefatos publicados está no [procedimento de implantação](../docs/implantacao.md#gerar-e-verificar-o-android).

## Roteiro de teste manual

As jornadas abaixo conferem operações conectadas e continuidade de estudo. Use um curso descartável de teste quando for alterar dados.

1. Instale o APK e confirme a entrada como visitante e a opção explícita de login.
2. Entre em uma conta, feche o aplicativo e confirme a restauração da sessão.
3. Selecione um curso remoto e abra ao menos uma unidade de estudo.
4. Desligue a rede, responda à prática da unidade e registre uma observação.
5. Feche e reabra o aplicativo ainda sem conexão; confirme curso e estado local.
6. Restaure a rede e confirme o envio automático ou a preservação das operações até sincronizar manualmente, conforme a preferência deste dispositivo.
7. Solicite recuperação de senha e confirme o retorno pelo link direto móvel.
8. Abra **Ações deste curso**: em **Fontes e arquivos**, salve uma exportação de proveniência JSON; em **Áudio do curso**, confira a biblioteca; em **Compartilhar curso**, verifique as opções de acesso.
9. Abra **Perfil** e confirme que é uma página reservada sem campos nem coleta; confira **Configurações → Conta**, **Aparência**, **Sincronização e dados deste dispositivo** e o retorno pelo botão Voltar.

Cursos próprios e compartilhados chegam pelo mesmo serviço relacional usado no site; o menu **Compartilhar** do Android fica fora desse percurso.

## Diagnóstico rápido

| Sintoma | Causa provável | Ação |
| --- | --- | --- |
| A compilação termina, mas o aplicativo não autentica | Configuração pública ausente ou incorreta | Configure URL e chave publicável e gere o APK novamente. |
| O emulador não alcança `localhost` | `localhost` aponta para o próprio emulador | Use `http://10.0.2.2:54321` na compilação de depuração. |
| A instalação recusa a atualização | O APK foi assinado com outra chave | Assine com o mesmo arquivo da instalação existente. Se for necessário desinstalar a versão anterior, confira e sincronize os dados pendentes antes de removê-la. |
| O retorno de login abre outro aplicativo ou não volta | Conflito no esquema `aralearn://` | Tente novamente; para distribuição controlada, migre para App Link HTTPS verificado. |
| Um curso não abre sem conexão | O curso ainda não havia sido replicado | Reconecte, abra o curso uma vez e aguarde a sincronização. |
