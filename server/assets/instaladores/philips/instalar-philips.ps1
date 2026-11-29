# DIGITAL ISP - instalador para TV Philips (Android TV / Google TV, Android 9 ate 14).
# Uso: clique duas vezes em INSTALAR.bat. Duas formas:
#   1) prepara o pendrive: baixa o app mais novo e copia para o pendrive ligado no computador;
#   2) instala pela rede (adb): o computador e a TV na mesma rede, com a depuracao ligada na TV.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$pasta  = Split-Path -Parent $MyInvocation.MyCommand.Path
$apk    = Join-Path $pasta 'DIGITAL-ISP-Telas.apk'
$pt     = Join-Path $pasta 'platform-tools'
$adb    = Join-Path $pt 'adb.exe'
$pacote = 'br.com.digitalisp.telas'
$site   = 'https://www.digitalisp.com.br/telas/app'

function Passo($t) { Write-Host ''; Write-Host "==> $t" -ForegroundColor Cyan }
function Aviso($t) { Write-Host $t -ForegroundColor Yellow }
function Fim($t, $ok) {
  Write-Host ''
  if ($ok) { Write-Host $t -ForegroundColor Green } else { Write-Host $t -ForegroundColor Red }
  Read-Host 'Aperte Enter para fechar' | Out-Null
  if ($ok) { exit 0 } else { exit 1 }
}

Write-Host 'DIGITAL ISP - instalador para TV Philips (Android TV / Google TV)' -ForegroundColor White
Write-Host 'Serve para as Philips com a Google Play. As com Titan OS ou Saphi nao aceitam apps de fora da loja.'

# 1) o APK: o da pasta, trocado pelo do site se saiu versao nova
Passo 'Conferindo o app do DIGITAL ISP'
try {
  $info = Invoke-RestMethod -UseBasicParsing "$site/latest.json"
  $hash = if (Test-Path $apk) { (Get-FileHash $apk -Algorithm SHA256).Hash.ToLower() } else { '' }
  if ($hash -ne $info.sha256) {
    Write-Host "Baixando a versao $($info.versionName) do site (uns 30 MB) ..."
    Invoke-WebRequest -UseBasicParsing "$site/latest.apk" -OutFile "$apk.baixando"
    if ((Get-FileHash "$apk.baixando" -Algorithm SHA256).Hash.ToLower() -ne $info.sha256) { Remove-Item "$apk.baixando"; throw 'o arquivo baixado veio errado' }
    Move-Item -Force "$apk.baixando" $apk
  }
  Write-Host "App pronto: versao $($info.versionName)"
} catch {
  if (-not (Test-Path $apk)) { Fim "Sem o app na pasta e sem acesso ao site ($($_.Exception.Message)). Confira a internet." $false }
  Aviso 'Sem acesso ao site agora; usando o app que veio na pasta.'
}

Write-Host ''
Write-Host 'Como voce quer instalar?'
Write-Host '  1 - Pelo pendrive (copia o app para o pendrive ligado neste computador)'
Write-Host '  2 - Pela rede (o computador instala direto na TV, na mesma rede)'
$modo = (Read-Host 'Digite 1 ou 2').Trim()

if ($modo -ne '2') {
  # ---------- PENDRIVE ----------
  Passo 'Procurando o pendrive'
  $discos = @()
  for ($i = 0; $i -lt 30 -and -not $discos.Count; $i++) {
    $discos = @(Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=2' | Where-Object { $_.Size -gt 0 })
    if (-not $discos.Count) { if ($i -eq 0) { Aviso 'Ligue o pendrive no computador (esperando ate 1 minuto) ...' }; Start-Sleep -Seconds 2 }
  }
  if (-not $discos.Count) { Fim 'Nenhum pendrive encontrado. Ligue o pendrive e rode de novo.' $false }
  $d = $discos[0]
  if ($discos.Count -gt 1) {
    for ($i = 0; $i -lt $discos.Count; $i++) { Write-Host "  $($i + 1) - $($discos[$i].DeviceID) $($discos[$i].VolumeName) ($([math]::Round($discos[$i].Size / 1GB, 1)) GB)" }
    $n = [int](Read-Host 'Qual pendrive? (numero)')
    if ($n -lt 1 -or $n -gt $discos.Count) { Fim 'Numero invalido.' $false }
    $d = $discos[$n - 1]
  }
  Write-Host "Pendrive: $($d.DeviceID) $($d.VolumeName) ($($d.FileSystem))"
  if ($d.FileSystem -eq 'NTFS') { Aviso 'Este pendrive esta em NTFS: muitas TVs so leem FAT32 ou exFAT. Se a TV nao mostrar o arquivo, formate o pendrive em exFAT.' }
  if ($d.FreeSpace -lt (Get-Item $apk).Length + 1MB) { Fim 'Sem espaco no pendrive para o app (precisa de uns 30 MB).' $false }
  $dest = Join-Path ($d.DeviceID + '\') 'DIGITAL-ISP-Telas.apk'
  Copy-Item -Force $apk $dest
  Copy-Item -Force (Join-Path $pasta 'LEIA-ME.txt') (Join-Path ($d.DeviceID + '\') 'DIGITAL-ISP-LEIA-ME.txt') -ErrorAction SilentlyContinue
  if ((Get-FileHash $dest -Algorithm SHA256).Hash -ne (Get-FileHash $apk -Algorithm SHA256).Hash) { Fim 'A copia para o pendrive veio errada. Tente outro pendrive.' $false }
  try { (New-Object -ComObject Shell.Application).Namespace(17).ParseName($d.DeviceID).InvokeVerb('Eject') } catch { }
  Write-Host ''
  Write-Host 'Agora, na TV:' -ForegroundColor White
  Write-Host ' 1. (uma vez so) Configuracoes > Sistema > Sobre: clique 7 vezes em "Build do SO Android TV".'
  Write-Host ' 2. (uma vez so) Na Google Play da TV, instale o "File Commander" (ou o "X-plore") e libere-o em'
  Write-Host '    Configuracoes > Apps > Seguranca e restricoes > Fontes desconhecidas.'
  Write-Host ' 3. Ligue o pendrive na TV, abra o gerenciador, escolha DIGITAL-ISP-Telas.apk e instale.'
  Write-Host '    Se o Play Protect avisar: "Mais detalhes" > "Instalar mesmo assim".'
  Write-Host ' 4. Abra o app e digite a chave da tela (gerada no painel em Telas > + TV box).'
  Fim "Pronto! O app esta no pendrive $($d.DeviceID) (ja pode tirar do computador)." $true
}

# ---------- PELA REDE (adb) ----------
Passo 'Conferindo o adb (ferramenta oficial do Google)'
if (-not (Test-Path $adb)) {
  $zip = Join-Path $pasta 'platform-tools.zip'
  Write-Host 'Baixando o platform-tools do Google (uns 7 MB) ...'
  Invoke-WebRequest -UseBasicParsing 'https://dl.google.com/android/repository/platform-tools-latest-windows.zip' -OutFile $zip
  Expand-Archive -Path $zip -DestinationPath $pasta -Force
  Remove-Item $zip
}
# daqui em diante o adb escreve avisos no stderr: nao parar o script por causa deles
$ErrorActionPreference = 'Continue'
& $adb start-server 2>$null | Out-Null

function Conectado($alvo) {
  $l = (& $adb devices 2>$null) -join "`n"
  return ($l -match [regex]::Escape($alvo) + '\s+device')
}
function NaoAutorizado($alvo) { return (((& $adb devices 2>$null) -join "`n") -match [regex]::Escape($alvo) + '\s+unauthorized') }

Write-Host ''
Write-Host 'Na TV, antes:' -ForegroundColor White
Write-Host ' 1. Configuracoes > Sistema > Sobre: clique 7 vezes em "Build do SO Android TV".'
Write-Host ' 2. Configuracoes > Sistema > Opcoes do desenvolvedor: ligue a "Depuracao USB"'
Write-Host '    e a "Depuracao sem fio" (Android 11 ou mais novo).'
Write-Host ' O IP da TV fica em Configuracoes > Rede e Internet (ou na tela da Depuracao sem fio).'
$ip = (Read-Host 'Digite o IP da TV (ex.: 192.168.0.50)').Trim()
if (-not $ip) { Fim 'Sem IP, nao da para continuar.' $false }
$ip = $ip -replace ':.*$', ''

Passo "Conectando na TV $ip"
$alvo = "${ip}:5555"
& $adb connect $alvo 2>&1 | Out-Null
Start-Sleep -Seconds 2
if (-not (Conectado $alvo)) {
  # Android 11+: a "Depuracao sem fio" pede o pareamento com codigo uma vez
  Write-Host 'A porta 5555 nao respondeu: vamos parear pela "Depuracao sem fio".'
  Write-Host 'Na TV: Opcoes do desenvolvedor > Depuracao sem fio > "Parear o dispositivo com um codigo".'
  $pp = (Read-Host 'Digite a PORTA que aparece junto do codigo (o numero depois dos dois pontos)').Trim()
  $cod = (Read-Host 'Digite o CODIGO de pareamento (6 numeros)').Trim()
  $saida = (& $adb pair "${ip}:$pp" $cod 2>&1) -join "`n"
  Write-Host $saida
  if ($saida -notmatch 'Successfully') { Fim 'O pareamento falhou. Confira o IP, a porta e o codigo (o codigo muda a cada vez).' $false }
  Write-Host 'Pareado. Agora a porta da tela principal da Depuracao sem fio (em "Endereco IP e porta").'
  $pc = (Read-Host 'Digite essa PORTA').Trim()
  $alvo = "${ip}:$pc"
  & $adb connect $alvo 2>&1 | Out-Null
  Start-Sleep -Seconds 2
}
for ($i = 0; $i -lt 30 -and -not (Conectado $alvo); $i++) {
  if ($i -eq 0 -and (NaoAutorizado $alvo)) { Aviso 'Na TV apareceu "Permitir depuracao?": marque "Sempre permitir deste computador" e clique OK.' }
  Start-Sleep -Seconds 2
}
if (-not (Conectado $alvo)) { Fim 'A TV nao respondeu. Confira se a depuracao esta ligada e se o computador esta na mesma rede.' $false }

$modelo = (& $adb -s $alvo shell getprop ro.product.model) -join ''
$marca  = (& $adb -s $alvo shell getprop ro.product.manufacturer) -join ''
$sdk    = [int]((& $adb -s $alvo shell getprop ro.build.version.sdk) -join '')
Write-Host "TV encontrada: $marca $modelo (Android SDK $sdk)"
if ($sdk -lt 24) { Fim 'Esta TV e antiga demais (precisa de Android 7 ou mais novo).' $false }


# ---------- INSTALACAO ----------
# O "adb install" comum manda o app em streaming e, em algumas Google TV (Philips TA7, Android 14), fica parado
# para sempre. Aqui o app vai primeiro como arquivo para a TV (adb push) e o instalador da propria TV (pm) instala
# de la. Se um jeito falhar, o script tenta o proximo; cada passo tem tempo limite.
$remoto = '/data/local/tmp/digitalisp.apk'
$tam    = (Get-Item $apk).Length
$mb     = [math]::Round($tam / 1MB, 1)
$tmp    = Join-Path $env:TEMP 'digitalisp-adb'
New-Item -ItemType Directory -Force $tmp | Out-Null

# roda o adb com tempo limite (em segundos); devolve a saida, se estourou o tempo e o codigo de saida
function Rodar([string[]]$argumentos, [int]$limite, [scriptblock]$aCada = $null, [switch]$OlheATv) {
  $o = Join-Path $tmp 'saida.txt'; $e = Join-Path $tmp 'erro.txt'
  Remove-Item $o, $e -ErrorAction SilentlyContinue
  $lista = @((@('-s', $alvo) + $argumentos) | ForEach-Object { if ($_ -match '\s') { '"' + $_ + '"' } else { $_ } })
  $p = Start-Process -FilePath $adb -ArgumentList $lista -NoNewWindow -PassThru -RedirectStandardOutput $o -RedirectStandardError $e
  $null = $p.Handle
  $seg = 0; $pontos = $false; $avisou = $false
  while (-not $p.HasExited -and $seg -lt $limite) {
    Start-Sleep -Seconds 1; $seg++
    if ($aCada) { if ($seg % 2 -eq 0) { & $aCada } }
    elseif ($seg % 5 -eq 0) { Write-Host -NoNewline '.'; $pontos = $true }
    if ($OlheATv -and $seg -ge 30 -and -not $avisou) {
      $avisou = $true
      Write-Host ''
      Aviso 'OLHE A TELA DA TV: se apareceu um aviso do Google Play Protect, escolha "Instalar mesmo assim"'
      Aviso "(ou ""Nao enviar"" / ""Permitir"") com o controle remoto. Esperando ate $limite segundos ..."
    }
  }
  $estourou = -not $p.HasExited
  if ($estourou) { try { $p.Kill() } catch { } }
  if ($pontos -or $aCada) { Write-Host '' }
  $codigo = if ($estourou) { -1 } else { $p.ExitCode }
  $txt = (@(Get-Content $o -ErrorAction SilentlyContinue) + @(Get-Content $e -ErrorAction SilentlyContinue)) -join "`n"
  return [pscustomobject]@{ Saida = $txt.Trim(); Estourou = $estourou; Codigo = $codigo; Ok = ((-not $estourou) -and ($txt -match '(^|\s)Success')) }
}

# o app esta na lista da TV? (o mesmo que: adb shell pm list packages | findstr br.com.digitalisp.telas)
function TemApp {
  $l = @((& $adb -s $alvo shell pm list packages $pacote 2>$null) | Where-Object { "$_".Trim() -eq "package:$pacote" })
  return ($l.Count -gt 0)
}
function Carimbo {
  $l = (& $adb -s $alvo shell dumpsys package $pacote 2>$null) | Where-Object { "$_" -match 'lastUpdateTime=' } | Select-Object -First 1
  if ($l) { return "$l".Trim() } else { return '' }
}
# o app mudou na TV desde o comeco? (vale para instalacao nova e para atualizacao)
function Instalou { $c = Carimbo; return [bool]($c -and $c -ne $script:carimboAntes) }

# erros em que nao adianta tentar outro jeito de instalar
$definitivo = 'INSTALL_FAILED_(UPDATE_INCOMPATIBLE|VERSION_DOWNGRADE|INSUFFICIENT_STORAGE|NO_MATCHING_ABIS|OLDER_SDK|DUPLICATE_PERMISSION|DUPLICATE_PACKAGE|ALREADY_EXISTS|INVALID_APK)|INSTALL_PARSE_FAILED'

function TamanhoNaTv { return ((& $adb -s $alvo shell stat -c %s $remoto 2>$null) -join '').Trim() }

function EnviarApk {
  Write-Host "Passo 1: enviando o app para a TV ($mb MB, ate 5 minutos) ..."
  & $adb -s $alvo shell rm -f $remoto 2>&1 | Out-Null
  $mostra = {
    $s = TamanhoNaTv
    if ($s -match '^\d+$') {
      $pc = [math]::Min(100, [math]::Floor([double]$s * 100 / $tam))
      $barra = ('#' * [math]::Floor($pc / 5)).PadRight(20, '-')
      Write-Host -NoNewline ("`r  [$barra] $pc%  " + [math]::Round([double]$s / 1MB, 1) + " de $mb MB   ")
    }
  }
  $r = Rodar @('push', $apk, $remoto) 300 $mostra
  if ($r.Estourou) { Aviso 'O envio do app passou de 5 minutos (a rede esta lenta ou a TV parou de responder).'; return $false }
  $s = TamanhoNaTv
  $ok = ($s -eq "$tam") -or (-not ($s -match '^\d+$') -and $r.Codigo -eq 0 -and $r.Saida -match 'pushed')
  if (-not $ok) {
    Aviso "O app nao chegou inteiro na TV (chegaram $s de $tam bytes)."
    if ($r.Saida) { Write-Host $r.Saida }
    return $false
  }
  Write-Host "  Enviado: $mb MB na TV ($remoto)."
  return $true
}

# tenta os jeitos de instalar, um depois do outro; devolve @{ Ok; Saida }
function Instalar {
  $ultima = ''
  if (EnviarApk) {
    $jeitos = @(
      @{ Nome = 'pm install (como se viesse da Google Play)'; Args = @('shell', 'pm', 'install', '-r', '-g', '-i', 'com.android.vending', $remoto) },
      @{ Nome = 'pm install (sem dizer a loja)';               Args = @('shell', 'pm', 'install', '-r', '-g', $remoto) }
    )
    foreach ($j in $jeitos) {
      Write-Host "Passo 2: instalando pelo $($j.Nome), ate 3 minutos ..."
      $r = Rodar $j.Args 180 -OlheATv
      if ($r.Ok) { return @{ Ok = $true; Saida = $r.Saida } }
      if ($r.Estourou) { Aviso 'Passou de 3 minutos sem resposta da TV.' } else { Aviso "A TV respondeu: $($r.Saida)" }
      if (Instalou) { return @{ Ok = $true; Saida = 'Success (conferido na TV)' } }
      if ($r.Saida) { $ultima = $r.Saida }
      if ($r.Saida -match $definitivo) { return @{ Ok = $false; Saida = $r.Saida } }
    }

    # a sessao do instalador, em partes (create / write / commit)
    Write-Host 'Passo 3: instalando pela sessao do instalador da TV (pm install-create / write / commit) ...'
    $c = Rodar @('shell', 'pm', 'install-create', '-r', '-g', '-S', "$tam") 30
    if ($c.Ok -and $c.Saida -match '\[(\d+)\]') {
      $id = $Matches[1]
      $w = Rodar @('shell', 'pm', 'install-write', '-S', "$tam", $id, 'base.apk', $remoto) 180
      if ($w.Ok) {
        $f = Rodar @('shell', 'pm', 'install-commit', $id) 180 -OlheATv
        if ($f.Ok) { return @{ Ok = $true; Saida = $f.Saida } }
        if ($f.Estourou) { Aviso 'A confirmacao da instalacao passou de 3 minutos.' } else { Aviso "A TV respondeu: $($f.Saida)" }
        if (Instalou) { return @{ Ok = $true; Saida = 'Success (conferido na TV)' } }
        if ($f.Saida) { $ultima = $f.Saida }
        if ($f.Saida -match $definitivo) { return @{ Ok = $false; Saida = $f.Saida } }
      } else {
        Aviso "A TV nao aceitou o app na sessao: $($w.Saida)"
        if ($w.Saida) { $ultima = $w.Saida }
        & $adb -s $alvo shell pm install-abandon $id 2>&1 | Out-Null
      }
    } else {
      Aviso "A TV nao abriu a sessao do instalador: $($c.Saida)"
      if ($c.Saida) { $ultima = $c.Saida }
    }
  }

  # o ultimo jeito: o adb install sem streaming (o adb manda o arquivo inteiro antes de instalar)
  Write-Host 'Passo 4: instalando pelo adb install --no-streaming, ate 5 minutos ...'
  $r = Rodar @('install', '--no-streaming', '-r', '-g', $apk) 300 -OlheATv
  if ($r.Ok) { return @{ Ok = $true; Saida = $r.Saida } }
  if (Instalou) { return @{ Ok = $true; Saida = 'Success (conferido na TV)' } }
  if ($r.Estourou) { Aviso 'Passou de 5 minutos sem terminar.' }
  if ($r.Saida) { $ultima = $r.Saida }
  return @{ Ok = $false; Saida = $ultima }
}

function Orientar($saida) {
  $desinstalar = "`"$adb`" -s $alvo uninstall $pacote"
  if ($saida -match 'INSTALL_FAILED_UPDATE_INCOMPATIBLE') {
    Aviso 'A TV ja tem um DIGITAL ISP assinado de outro jeito (versao antiga ou de teste). E preciso desinstalar a antiga:'
    Aviso "  $desinstalar"
    Aviso '(ou na TV: Configuracoes > Apps > DIGITAL ISP > Desinstalar). Depois rode este instalador de novo.'
  } elseif ($saida -match 'INSTALL_FAILED_VERSION_DOWNGRADE') {
    Aviso 'A TV ja tem uma versao MAIS NOVA do DIGITAL ISP. Para por esta, desinstale a da TV antes:'
    Aviso "  $desinstalar"
  } elseif ($saida -match 'VERIFICATION') {
    Aviso 'O Google Play Protect barrou a instalacao. Na TV: abra a Google Play > foto do perfil > Play Protect >'
    Aviso 'engrenagem > desligue "Verificar apps com o Play Protect", rode de novo e depois ligue de volta.'
    Aviso 'Ou use o modo 1 (pendrive) e escolha "Instalar mesmo assim" na TV.'
  } elseif ($saida -match 'INSTALL_FAILED_INSUFFICIENT_STORAGE') {
    Aviso 'Falta espaco na TV. Desinstale apps que nao usa (Configuracoes > Apps) e rode de novo.'
  } elseif ($saida -match 'INSTALL_FAILED_USER_RESTRICTED') {
    Aviso 'A TV bloqueou a instalacao pelo computador. Em Opcoes do desenvolvedor, ligue "Instalar via USB"'
    Aviso '(se existir) e desligue "Verificar apps via USB"; rode de novo, ou use o modo 1 (pendrive).'
  } elseif ($saida -match 'INSTALL_PARSE_FAILED|INSTALL_FAILED_INVALID_APK') {
    Aviso 'O arquivo do app veio estragado. Apague o DIGITAL-ISP-Telas.apk desta pasta e rode de novo (ele baixa outro).'
  } elseif ($saida -match 'INSTALL_FAILED_NO_MATCHING_ABIS|INSTALL_FAILED_OLDER_SDK') {
    Aviso 'Esta TV nao e compativel com o app (processador ou Android antigo demais).'
  } else {
    Aviso 'A TV nao terminou a instalacao por nenhum dos jeitos. Tente: tirar a TV da tomada por 1 minuto, ligar'
    Aviso 'de novo e rodar este instalador; ou use o modo 1 (pendrive).'
  }
}

Passo "Instalando o DIGITAL ISP ($mb MB; leva de 30 segundos a uns minutos)"
$script:carimboAntes = Carimbo
# No Google TV o Play Protect confere cada app instalado pelo adb e pode parar esperando uma resposta na TV.
# Desliga essa conferencia so durante a instalacao (e volta como estava no fim).
function Ajuste($nome) { ((& $adb -s $alvo shell settings get global $nome 2>$null) -join '').Trim() }
$antes = @{}
foreach ($n in 'verifier_verify_adb_installs', 'package_verifier_enable') {
  $antes[$n] = Ajuste $n
  & $adb -s $alvo shell settings put global $n 0 2>&1 | Out-Null
}
$res = @{ Ok = $false; Saida = '' }
try {
  $res = Instalar
  if (-not $res.Ok -and $res.Saida -match 'INSTALL_FAILED_(UPDATE_INCOMPATIBLE|VERSION_DOWNGRADE)') {
    Write-Host $res.Saida
    Orientar $res.Saida
    $q = (Read-Host 'Desinstalar a versao que esta na TV agora e instalar esta? (a tela vai pedir a chave de novo) S/n').Trim()
    if ($q -notmatch '^[nN]') {
      $u = Rodar @('uninstall', $pacote) 60
      Write-Host $u.Saida
      $script:carimboAntes = ''
      $res = Instalar
    }
  }
} finally {
  # volta o Play Protect como estava e apaga o arquivo temporario da TV
  foreach ($n in $antes.Keys) {
    $v = $antes[$n]
    if ($v -and $v -ne 'null') { & $adb -s $alvo shell settings put global $n $v 2>&1 | Out-Null } else { & $adb -s $alvo shell settings delete global $n 2>&1 | Out-Null }
  }
  & $adb -s $alvo shell rm -f $remoto 2>&1 | Out-Null
}

Passo 'Conferindo na TV (pm list packages)'
if (-not (TemApp)) {
  if ($res.Saida) { Write-Host 'Mensagem da TV:'; Write-Host $res.Saida }
  Orientar "$($res.Saida)"
  Fim 'A instalacao falhou: o DIGITAL ISP nao aparece na lista de apps da TV.' $false
}
if (-not $res.Ok) {
  if ($res.Saida) { Write-Host 'Mensagem da TV:'; Write-Host $res.Saida }
  Orientar "$($res.Saida)"
  Fim 'O DIGITAL ISP ja estava na TV, mas a versao nova nao entrou (veja a mensagem acima).' $false
}
Write-Host "Instalado: $pacote esta na lista de apps da TV." -ForegroundColor Green

Passo 'Liberando para abrir sozinho ao ligar a TV'
& $adb -s $alvo shell appops set $pacote SYSTEM_ALERT_WINDOW allow 2>&1 | Out-Null
& $adb -s $alvo shell dumpsys deviceidle whitelist "+$pacote" 2>&1 | Out-Null
$casa = (Read-Host 'Usar o DIGITAL ISP como tela inicial da TV (abre sozinho ao ligar)? S/n').Trim()
if ($casa -notmatch '^[nN]') {
  $r = (& $adb -s $alvo shell cmd package set-home-activity "$pacote/.MainActivity" 2>&1) -join ' '
  if ($r -match 'Success') { Write-Host 'Feito: o DIGITAL ISP e a tela inicial.' } else { Aviso 'A TV nao deixou trocar a tela inicial por aqui; faca pelo menu do app (cima, cima, baixo, baixo, OK).' }
}

Passo 'Abrindo o app na TV'
$m = (& $adb -s $alvo shell monkey -p $pacote -c android.intent.category.LEANBACK_LAUNCHER 1 2>&1) -join ' '
if ($m -match 'No activities|aborted|Error') {
  $a = (& $adb -s $alvo shell am start -n "$pacote/.MainActivity" 2>&1) -join ' '
  if ($a -match 'Error') { Aviso 'Nao consegui abrir o app sozinho; abra o DIGITAL ISP pela lista de apps da TV.' }
}
Fim 'Pronto! O DIGITAL ISP esta instalado e aberto na TV. Agora e so digitar a chave da tela (painel: Telas > + TV box).' $true
