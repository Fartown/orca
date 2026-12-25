import { detectUiLanguage, type SupportedUiLocale } from '../../../shared/i18n/ui-locale'

// Old shells may log URLs on failure. This static page never receives a token or reads the clipboard.
const instructions: Record<SupportedUiLocale, string> = {
  en: 'Paste the link you copied in Orca into the browser address bar and open it.',
  zh: '请在浏览器地址栏粘贴刚从 Orca 复制的链接，然后打开。',
  'zh-Hant': '請在瀏覽器網址列貼上剛從 Orca 複製的連結，然後開啟。',
  de: 'Füge den in Orca kopierten Link in die Adressleiste des Browsers ein und öffne ihn.',
  es: 'Pega el enlace que copiaste en Orca en la barra de direcciones del navegador y ábrelo.',
  fr: 'Collez le lien copié dans Orca dans la barre d’adresse du navigateur et ouvrez-le.',
  ja: 'Orca でコピーしたリンクをブラウザのアドレスバーに貼り付けて開いてください。',
  ko: 'Orca에서 복사한 링크를 브라우저 주소창에 붙여넣고 여세요.',
  pt: 'Cole o link copiado no Orca na barra de endereços do navegador e abra-o.',
  ru: 'Вставьте скопированную в Orca ссылку в адресную строку браузера и откройте её.',
  tr: 'Orca’da kopyaladığınız bağlantıyı tarayıcının adres çubuğuna yapıştırıp açın.'
}

export function artifactShareOpenHelp(acceptLanguage = ''): string {
  const { locale } = detectUiLanguage(acceptLanguage.split(/[,;]/, 1), 'browser')
  return `<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Orca</title></head><body><main><h1>Orca</h1><p>${instructions[locale]}</p></main></body></html>`
}
