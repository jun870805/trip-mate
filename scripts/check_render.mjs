import { build } from "esbuild";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const target = await mkdtemp(path.join(tmpdir(), "trip-mate-render-"));
try {
  await build({
    stdin: {
      resolveDir: path.resolve("frontend"),
      loader: "tsx",
      contents: `
        import assert from 'node:assert/strict'
        import { createElement } from 'react'
        import { renderToStaticMarkup } from 'react-dom/server'
        import { Overview, Itinerary, Fund, Expenses, Tasks } from './src/pages/TripViews'
        import App from './src/App'
        import { ChatPanel } from './src/ai/ui/ChatPanel'
        import { EmailPreview } from './src/features/trip-ai/EmailPreview'
        import { ChangePreview } from './src/features/trip-ai/ChangePreview'
        import { ItineraryList } from './src/components/ItineraryList'
        import { ItineraryTagInput } from './src/components/ItineraryTagInput'
        import { MarkdownContent } from './src/components/MarkdownContent'
        import { ItineraryDetailsDialog } from './src/components/ItineraryDetailsDialog'
        import { ItineraryNotes } from './src/components/ItineraryNotes'
        import { TripMetadata } from './src/components/TripMetadata'
        import { FlightPages } from './src/components/FlightPages'
        import flightPageStyles from './src/components/FlightPages.module.css'
        import { TripFacts } from './src/components/TripFacts'
        import { TripEditing, TripForm } from './src/components/TripEditor'
        import { CatalogEditor } from './src/components/CatalogEditor'
        import { GuideTools } from './src/components/ui'
        import { TripReadFailure } from './src/components/TripReadFailure'
        import { OfflineTrip } from './src/components/OfflineTrip'
        import { createSnapshot } from './src/data/offline-snapshot'
        import { parseCatalog, parseTrip, tripSheets } from './src/data/portal'
        import { dateInTimezone } from './src/data/timezone'
        import { DatePicker } from './src/components/DatePicker'
        import { pickerInputDisplay } from './src/data/date-picker'
        import { TimeWheel } from './src/components/TimeWheel'
        import { PdfExportDialog } from './src/components/PdfExportDialog'
        import { TripHeaderActions } from './src/components/TripHeaderActions'
        import { IconTextLink } from './src/components/IconTextLink'
        import iconLinkStyles from './src/components/IconTextLink.module.css'
        import { CloseButton } from './src/components/CloseButton'
        import { GuideSharing } from './src/components/GuideSharing'
        import { DRIVE_FILE_SCOPE } from './src/data/guide-auth'
        import bookingStyles from './src/components/BookingCards.module.css'
        import itineraryStyles from './src/pages/Itinerary.module.css'
        import demo from './src/data/demo.json'
        const trip = parseCatalog(demo['旅程清單'])[0]
        const data = parseTrip(trip, demo)
        const chat = renderToStaticMarkup(createElement(ChatPanel, {
          entries: [{id:0,role:'user',text:'查詢行程',files:['行程.pdf']}],
          disabled:false,status:'唯讀查詢',onSend:async()=>{},
        }))
        for (const text of ['查詢行程','行程.pdf','上傳檔案','送出','聊天記錄']) assert.ok(chat.includes(text))
        const welcome = renderToStaticMarkup(createElement(ChatPanel, {entries:[],disabled:false,status:'',onSend:async()=>{}}))
        assert.ok(welcome.includes('您好！ 我是您的 AI 助手') && welcome.includes('輸入提示詞即可開始使用，或是可以先試試以下功能～'))
        const preview = {id:'approval',scopeId:trip.id,toolName:'itinerary_update',summary:'修改行程',changes:[{
          operation:'update',target:'I001',before:{行程ID:'I001',標題:'景點',開始時間:'09:00'},after:{行程ID:'I001',標題:'景點',開始時間:'10:00'},
        }]}
        const changes = renderToStaticMarkup(createElement(ChangePreview, {preview,showIds:false,disabled:false,onApprove(){},onReject(){}}))
        for (const text of ['09:00','10:00','確認儲存','取消變更']) assert.ok(changes.includes(text))
        const emailPreview=renderToStaticMarkup(createElement(EmailPreview,{preview:{id:'email',scopeId:trip.id,toolName:'itinerary_request_email',summary:'寄送需求',changes:[{operation:'create',after:{收件人:'guide@example.com',主旨:'調整行程',內容:'第二天希望調整午餐。<script>alert(1)</script>'}}]},disabled:false,onApprove(){},onReject(){}}))
        for(const text of ['guide@example.com','確認寄送','取消寄送','第二天希望調整午餐']) assert.ok(emailPreview.includes(text))
        assert.ok(!emailPreview.includes('<script>') && !emailPreview.includes('確認儲存'))
        assert.ok(!changes.includes('I001'), 'Ordinary users must not see business IDs in AI preview')
        assert.ok(!renderToStaticMarkup(createElement(MarkdownContent, {text:'![tracking](https://example.com/pixel.png)',allowImages:false})).includes('<img'), 'AI model images must not trigger arbitrary network requests')
        globalThis.window = { location: { pathname: '/' } }
        const home = renderToStaticMarkup(createElement(App))
        assert.ok(home.includes('選擇旅程'))
        for (const text of ['查看範例', '試算表範本與設定方式', '網站設定教學']) assert.ok(!home.includes(text), 'Guide tools must be hidden from visitors')
        assert.ok(!home.includes('大阪三日'), 'Real empty catalog must not display sample trips')
        assert.ok(home.includes('導遊登入') && !home.includes('新增旅程'), 'Viewing must not expose edit controls')
        const session = { email: 'guide@example.com', token: 'secret-not-in-html', expiresAt: Date.now() + 3600000 }
        assert.equal(renderToStaticMarkup(createElement(GuideTools, { session: null, sampleHref: '/demo/T001/overview' })), '')
        const tools = renderToStaticMarkup(createElement(GuideTools, { session, sampleHref: '/demo/T001/overview' }))
        for (const text of ['查看範例', '試算表範本與設定方式', '網站設定教學', '新增旅程']) assert.ok(tools.includes(text))
        assert.ok(tools.indexOf('網站設定教學') > tools.indexOf('試算表範本與設定方式'))
        for (const sessionOrNull of [null, session]) {
          const denied = renderToStaticMarkup(createElement(TripReadFailure, { trip, message: '403', accessDenied: true, session: sessionOrNull, retry() {} }))
          for (const text of ['旅程總覽', trip.name, '此旅程暫不開放觀看', '重新讀取']) assert.ok(denied.includes(text))
          assert.ok(!denied.includes('每位團員的餘額') && !denied.includes('旅程功能'), 'Restricted trips must not render cached content or functional navigation')
          assert.equal(denied.includes('一般存取權'), Boolean(sessionOrNull), 'Only guides see sharing instructions')
          assert.equal(denied.includes('試算表'), Boolean(sessionOrNull), 'Only signed-in guides see spreadsheet details')
          if (!sessionOrNull) assert.ok(denied.includes('請稍後再試，或聯絡導遊。'))
          assert.ok(!denied.includes(session.token), 'A guide token must never be rendered')
        }
        const unknownFailure = renderToStaticMarkup(createElement(TripReadFailure, { trip, message: 'API 設定有誤', accessDenied: false, session: null, retry() {} }))
        assert.ok(unknownFailure.includes('目前無法讀取資料') && unknownFailure.includes('請稍後再試，或聯絡導遊。'))
        assert.ok(!unknownFailure.includes('API 設定有誤'))
        const guideFailure = renderToStaticMarkup(createElement(TripReadFailure, { trip, message: 'API 設定有誤', accessDenied: false, session, retry() {} }))
        assert.ok(guideFailure.includes('API 設定有誤'))
        assert.ok(!unknownFailure.includes('此旅程暫不開放觀看'))
        window.location.pathname = '/demo/T001/overview'
        const restrictedDemo = renderToStaticMarkup(createElement(App))
        assert.ok(restrictedDemo.includes('請先以導遊帳號登入後查看範例'))
        assert.ok(!restrictedDemo.includes(trip.name), 'Direct sample links must also require login')
        window.location.pathname = '/'
        const handlers = { onLogin() {}, onExpired() {}, onClose() {}, onSaved() {}, onBusy() {} }
        for (const target of [{ trip: null }, { trip }, { trip, remove: true }]) {
          const form = renderToStaticMarkup(createElement(CatalogEditor, { target, catalogId: 'catalog', before: demo['旅程清單'], session, loginBusy: false, authError: '', ...handlers }))
          assert.ok(form.includes('role="') || form.includes('<dialog'))
          assert.ok(!form.includes(session.token), 'OAuth token must not be rendered')
          if (!target.trip) assert.ok(!/readonly(?:=|\s|>)/i.test(form), 'Automatically suggested ID must be editable when adding')
          if (!target.trip) assert.ok(form.includes('建立空白旅程試算表') && form.includes('建立並填入 ID'), 'New trips must offer file creation')
          else assert.ok(!form.includes('建立並填入 ID'), 'Existing-trip edits must not create extra files')
          if(target.trip && !target.remove) assert.ok(form.includes('value="2027/05/01"'), 'Editable date inputs must display slash-separated dates')
          if (!target.trip) assert.ok(form.includes('搜尋國家／地區') && form.includes('role="combobox"'), 'New file creation must offer country search')
        }
        const manager={...session,email:'manager@example.com'}
        for(const target of [{trip:null},{trip,remove:true}]) {
          const denied=renderToStaticMarkup(createElement(CatalogEditor,{target,catalogId:'catalog',before:demo['旅程清單'],session:manager,loginBusy:false,authError:'',...handlers}))
          assert.ok(denied.includes('非管理員') && denied.includes('只有超級使用者') && !denied.includes('name="tripName"'))
          assert.ok(!denied.includes('建立並填入 ID') && denied.includes('disabled=""'))
        }
        const allowedEdit=renderToStaticMarkup(createElement(CatalogEditor,{target:{trip},catalogId:'catalog',before:demo['旅程清單'],session:manager,loginBusy:false,authError:'',...handlers}))
        assert.ok(allowedEdit.includes('name="tripName"') && !allowedEdit.includes('非管理員') && !allowedEdit.includes('旅程 ID'))
        for(const text of ['旅程試算表 ID 或網址','檢查公開讀取','同步導遊編輯權','建立空白旅程試算表']) assert.ok(!allowedEdit.includes(text), 'Ordinary guides must not see the spreadsheet settings block')
        for (const [component, text] of [[Overview, '旅程總覽'], [Itinerary, '匯出 PDF'], [Fund, '公共餘款'], [Expenses, '行前收款狀況'], [Tasks, '開團進度']]) {
          const html = renderToStaticMarkup(createElement(component, { data, routeRoot: '/demo/T001' }))
          assert.ok(html.includes(text), text)
          assert.ok(!html.includes('NaN') && !html.includes('undefined'), 'Unexpected invalid value')
          assert.ok(!html.includes('—') && !html.includes('–'), 'Date/time ranges must use a half-width hyphen')
          assert.ok(!/2027-[0-9]{2}-[0-9]{2}/.test(html.replace(/<[^>]*>/g,'')), 'Dates in reading views must use slashes')
        }
        const partial = {...data, sectionErrors:{accounting:'bad amount',tasks:'bad task'}}
        const partialOverview = renderToStaticMarkup(createElement(Overview, {data:partial,routeRoot:'/trip/T001'}))
        assert.ok(partialOverview.includes('帳務資料暫時無法顯示') && partialOverview.includes('開團進度暫時無法顯示'))
        assert.ok(!partialOverview.includes('公積金現金餘額') && !partialOverview.includes('行前尚待收款'), 'Invalid accounting must not appear as valid zero totals')
        const fundHtml = renderToStaticMarkup(createElement(Fund, {data}))
        assert.ok(fundHtml.includes('公積金對帳') && fundHtml.includes('個人餘額合計'))
        const groupedFund = renderToStaticMarkup(createElement(Fund, {data:{...data, trip:{...data.trip,start:'2027-05-01',end:'2027-05-03'}, transactions:[
          {...data.transactions[0],id:'F903',date:'2027-05-02',title:'later-transaction'},
          {...data.transactions[0],id:'F902',date:'2027-05-01',title:'first-same-day'},
          {...data.transactions[0],id:'F904',date:'2027-05-01',title:'second-same-day'},
          {...data.transactions[0],id:'F901',date:'2026-12-31',title:'before-trip'},
        ]}}))
        assert.equal((groupedFund.match(/class="day-group"/g)||[]).length,3, 'Fund groups transactions once per date')
        assert.ok(groupedFund.indexOf('before-trip') < groupedFund.indexOf('first-same-day') && groupedFund.indexOf('second-same-day') < groupedFund.indexOf('later-transaction'), 'Fund dates sort oldest first')
        assert.ok(groupedFund.indexOf('first-same-day') < groupedFund.indexOf('second-same-day'), 'Same-day transaction order is preserved')
        assert.ok(groupedFund.includes('DAY 1') && groupedFund.includes('5/1 (六)') && groupedFund.includes('2026/12/31 (四)') && !groupedFund.includes('DAY 0'), 'Fund headings follow itinerary calendar rules')
        for(const type of ['支出','儲值','退款','調整']) {
          const ledgerHtml=renderToStaticMarkup(createElement(Fund,{data:{...data,transactions:[{...data.transactions[0],type,amount:-1000,shares:[{memberId:'M001',amount:-501},{memberId:'M002',amount:-501}]}]}}))
          const rowHtml=ledgerHtml.slice(ledgerHtml.indexOf('<details class="ledger-row"'))
          assert.ok(rowHtml.startsWith('<details class="ledger-row">'), 'Transactions start collapsed')
          assert.ok(rowHtml.includes('<summary class="ledger-main">') && rowHtml.indexOf('</summary>') < rowHtml.indexOf('class="ledger-shares"'), 'Transaction heading toggles participant details')
          assert.ok(rowHtml.includes('class="ledger-shares"'), 'Every transaction type retains participant details: '+type)
          if(type==='支出') assert.ok(rowHtml.indexOf('公共餘款增加') < rowHtml.indexOf('</small>') && rowHtml.indexOf('</small>') < rowHtml.indexOf('class="ledger-shares"'), 'Complete allocation summary must precede participant details')
        }
        for(const [shareAmount, showsSummary] of [[-500,false],[-501,true]]) {
          const transaction={...data.transactions[0],type:'支出',amount:-1000,shares:[{memberId:'M001',amount:shareAmount},{memberId:'M002',amount:shareAmount}]}
          const html=renderToStaticMarkup(createElement(Fund,{data:{...data,transactions:[transaction]}}))
          assert.equal(html.includes('ledger-summary'),showsSummary,'Show allocation summary only for nonzero surplus')
          assert.ok(html.includes('class="ledger-shares"'),'Hiding the zero-surplus summary must retain participants')
        }
        for(const [amounts, equal] of [[[1000,1000],true],[[1000,2000],false]]) {
          const html=renderToStaticMarkup(createElement(Fund,{data:{...data,currency:'IDR',members:[{id:'M001',name:'蕃薯',balance:0},{id:'M002',name:'蕾蕾',balance:0}],transactions:[{...data.transactions[0],type:'儲值',amount:amounts[0]+amounts[1],shares:amounts.map((amount,index)=>({memberId:index?'M002':'M001',amount}))}]}}))
          const participants=html.slice(html.indexOf('<div class="ledger-shares">')).split('</div>')[0]
          if(equal) {
            assert.ok(participants.includes('每人') && participants.includes('參與人員：蕃薯、蕾蕾'),'Equal shares display the amount once followed by participant names')
            assert.equal((participants.match(/IDR/g)||[]).length,1)
          } else {
            assert.ok(!participants.includes('每人') && participants.includes('蕃薯') && participants.includes('蕾蕾'),'Unequal legacy shares retain individual amounts')
            assert.equal((participants.match(/IDR/g)||[]).length,2)
          }
        }
        const expenseHtml = renderToStaticMarkup(createElement(Expenses, {data}))
        assert.ok(expenseHtml.includes('團員收款摘要') && expenseHtml.includes('只看未收齊'))
        assert.ok(expenseHtml.indexOf('<h3>所有費用</h3>') < expenseHtml.indexOf('<h3>團員收款摘要</h3>'), 'Expense list must appear before member collection summary')
        const categoryExpenses=renderToStaticMarkup(createElement(Expenses,{data:{...data,expenses:[
          {...data.expenses[0],id:'E901',date:'2027-05-02',title:'category-transport-first',category:'交通'},
          {...data.expenses[0],id:'E902',date:'2027-04-01',title:'category-meal',category:'餐飲'},
          {...data.expenses[0],id:'E903',date:'2027-04-03',title:'category-transport-second',category:'交通'},
          {...data.expenses[0],id:'E904',title:'fund-item-hidden',method:'公積金'},
        ],transactions:[
          {...data.transactions[0],type:'支出',amount:-1000,shares:[{memberId:'M001',amount:-334},{memberId:'M002',amount:-334},{memberId:'M003',amount:-334}]},
          {...data.transactions[0],type:'支出',amount:-1000,shares:[{memberId:'M001',amount:-334},{memberId:'M002',amount:-334},{memberId:'M003',amount:-334}]},
        ]}}))
        const expenseList=categoryExpenses.slice(categoryExpenses.indexOf('<h3>所有費用</h3>'),categoryExpenses.indexOf('<h3>團員收款摘要</h3>'))
        assert.equal((expenseList.match(/class="expense-category-group"/g)||[]).length,3,'Expense list groups by category and aggregates fund items')
        assert.ok(expenseList.indexOf('category-transport-first')<expenseList.indexOf('category-transport-second') && expenseList.indexOf('category-transport-second')<expenseList.indexOf('category-meal'),'Category items stay together in source order')
        assert.ok(!expenseList.includes('2027/') && !expenseList.includes('D1 -') && !expenseList.includes('fund-item-hidden'),'No dates or individual fund expenses in summary')
        assert.equal((expenseList.match(/<strong>公積金支出<[/]strong>/g)||[]).length,1)
        assert.ok(expenseList.includes('JPY 668'),'Fund cost rounds up each share before summing')
        assert.ok(/class="badge soft">交通<[/]span>/.test(expenseList),'Expense category uses a badge')
        const perPersonExpenses=renderToStaticMarkup(createElement(Expenses,{data:{...data,expenses:[{...data.expenses[0],id:'E001',amount:100001,category:'其他',title:'existing-other'}],dues:['M001','M002','M003'].map(memberId=>({expenseId:'E001',memberId,expected:1,received:0,status:'未收'}))}}))
        const perPersonList=perPersonExpenses.slice(perPersonExpenses.indexOf('<h3>所有費用</h3>'),perPersonExpenses.indexOf('<h3>團員收款摘要</h3>'))
        assert.ok(perPersonList.includes('TWD 333.34'),'Pretrip expense uses its participant count and rounds up')
        assert.equal((perPersonList.match(/class="expense-category-group"/g)||[]).length,1,'Fund spending merges into existing Other category')
        assert.ok(perPersonList.includes('公積金支出') && !perPersonList.includes('每人全部參加') && !perPersonList.includes('不含公共尾差'),'Fund row omits explanatory subtitle')
        const itineraryHtml = renderToStaticMarkup(createElement(Itinerary, {data}))
        assert.ok(itineraryHtml.includes('<small>T1</small>') && itineraryHtml.includes('<small>T2</small>'))
        for (const [departure, arrival] of [['', 'T2'], ['T1', ''], ['', '']]) {
          const flight = {...data.tables['航班'][0], 出發航廈:departure, 抵達航廈:arrival}
          const html = renderToStaticMarkup(createElement(Itinerary, {data:{...data,tables:{...data.tables,航班:[flight]}}}))
          for (const [airport, terminal, time] of [[flight['出發機場'], departure, flight['出發時間']], [flight['抵達機場'], arrival, flight['抵達時間']]]) {
            const terminalRow = departure || arrival ? '<small>'+terminal+'</small>' : ''
            assert.ok(html.includes('<strong>'+airport+'</strong>'+terminalRow+'<b>'+time.slice(11,16)), 'Keep both terminal rows when either terminal is present; omit both when neither is present')
          }
        }
        const tagSelect=itineraryHtml.match(/<select aria-label="行程標籤"[^>]*>(.*?)<[/]select>/)?.[1]
        assert.ok(tagSelect && tagSelect.includes('全部標籤'))
        for(const tag of ['交通','住宿','景點','自由活動']) assert.ok(tagSelect.includes('value="'+tag+'"'), 'Tag choices include every itinerary date')
        assert.ok(itineraryHtml.includes('>DAY 1</span><h3>5/1 (六)</h3>') && itineraryHtml.includes('>DAY 3</span><h3>5/3 (一)</h3>'))
        assert.ok(itineraryHtml.includes('<option value="2027-05-01">D1 - 5/1(六)</option>'))
        const outsideDates=['2027-04-30','2027-05-04']
        const outsideItinerary=renderToStaticMarkup(createElement(Itinerary,{data:{...data,tables:{...data.tables,每日行程:outsideDates.map((date,index)=>({...data.tables['每日行程'][0],日期:date,行程ID:'I90'+index}))}}}))
        assert.ok(!outsideItinerary.includes('DAY 4') && !outsideItinerary.includes('D4 -') && outsideItinerary.includes('<option value="2027-05-04">5/4(二)</option>'), 'Itinerary and date selector omit day numbers after the trip')
        const outsideFund=renderToStaticMarkup(createElement(Fund,{data:{...data,transactions:outsideDates.map((date,index)=>({...data.transactions[0],date,id:'F90'+index}))}}))
        assert.ok(!outsideFund.includes('DAY ') && outsideFund.includes('4/30 (五)') && outsideFund.includes('5/4 (二)'), 'Fund omits day numbers before and after the trip')
        const sharedMetadata=renderToStaticMarkup(createElement(TripMetadata,{data}))
        assert.ok(itineraryHtml.includes(sharedMetadata), 'PDF header must reuse the website metadata component')
        assert.ok(sharedMetadata.includes('匯率：1 TWD = 4.5 JPY') && sharedMetadata.includes('時差：+1 小時'))
        assert.ok(sharedMetadata.includes('日本・大阪') && sharedMetadata.includes('2027/05/01 - 2027/05/03'))
        const emptyDays = {...data,tables:{...data.tables,每日行程:[]}}
        const emptyDaysHtml=renderToStaticMarkup(createElement(Itinerary,{data:emptyDays}))
        for(const date of ['D1 - 5/1(六)','D2 - 5/2(日)','D3 - 5/3(一)']) assert.ok(emptyDaysHtml.includes(date), 'Date selector must include every trip day even without entries')
        assert.ok(emptyDaysHtml.includes('尚未安排當日行程'))
        const crossYearTrip={...trip,start:'2027-12-31',end:'2028-01-02'}
        const crossYearHtml=renderToStaticMarkup(createElement(Itinerary,{data:{...emptyDays,trip:crossYearTrip}}))
        assert.ok(crossYearHtml.includes('<option value="2028-01-01">D2 - 2028/1/1(六)</option>'))
        assert.ok(crossYearHtml.includes('>DAY 1</span><h3>2027/12/31 (五)</h3>') && crossYearHtml.includes('2027/12/31 - 2028/01/02'), 'Overview keeps the large DAY layout and full trip years')

        const sharedLink=renderToStaticMarkup(createElement(IconTextLink,{href:'https://example.com',icon:'home'},'訂房網站'))
        assert.ok(sharedLink.includes('class="'+iconLinkStyles.link+'"') && sharedLink.includes('width="14"'))
        assert.ok(sharedLink.includes('rel="noopener noreferrer"') && sharedLink.includes('target="_blank"'))
        assert.ok(!sharedLink.includes('text-link') && !sharedLink.includes('button'))
        assert.equal(renderToStaticMarkup(createElement(IconTextLink,{href:'javascript:alert(1)',icon:'home'},'無效連結')), '')
        const internalLink=renderToStaticMarkup(createElement(IconTextLink,{href:'/trip/T001',icon:'back',external:false},'所有旅程'))
        assert.ok(internalLink.includes('href="/trip/T001"') && !internalLink.includes('target='))
        const simpleNotes=renderToStaticMarkup(createElement(ItineraryNotes,{note:'餐廳 https://maps.app.goo.gl/example'}))
        assert.ok(simpleNotes.includes('<svg') && simpleNotes.includes('>Google Maps</span></a>') && simpleNotes.includes('餐廳 <a ') && simpleNotes.includes('rel="noopener noreferrer"'))
        const fullMapNotes=renderToStaticMarkup(createElement(ItineraryNotes,{note:'集合 https://www.google.com/maps/place/大阪城/ 出發'}))
        assert.ok(fullMapNotes.includes('>Google Maps</span></a>') && !fullMapNotes.includes('>大阪城</span></a>'))
        assert.ok(fullMapNotes.includes('集合 <a ') && fullMapNotes.includes('</a> 出發'))
        const externalNotes=renderToStaticMarkup(createElement(ItineraryNotes,{note:'網站 https://example.com/menu 備註'}))
        assert.ok(externalNotes.includes('href="https://example.com/menu"') && externalNotes.includes('>開啟連結</span></a>'))
        assert.ok(externalNotes.includes('網站 <a ') && externalNotes.includes('</a> 備註'))
        assert.ok(!externalNotes.includes('>Google Maps</span></a>') && externalNotes.includes('rel="noopener noreferrer"'))
        const punctuatedSubtitle=renderToStaticMarkup(createElement(ItineraryNotes,{note:'午餐 https://example.com/menu。集合'}))
        assert.ok(punctuatedSubtitle.includes('href="https://example.com/menu"') && punctuatedSubtitle.includes('。集合'), 'Bare URL punctuation remains ordinary subtitle text')
        const namedSubtitle=renderToStaticMarkup(createElement(ItineraryNotes,{note:'集合 [交通資訊](https://example.com/transit) 後出發'}))
        assert.ok(namedSubtitle.includes('>交通資訊</span></a>') && namedSubtitle.includes('href="https://example.com/transit"'))
        assert.ok(!namedSubtitle.includes('>開啟連結</span></a>') && namedSubtitle.includes('集合 <a '))
        const namedMap=renderToStaticMarkup(createElement(ItineraryNotes,{note:'[集合地圖](https://maps.app.goo.gl/example)'}))
        assert.ok(namedMap.includes('>集合地圖</span></a>') && !namedMap.includes('>Google Maps</span></a>') && namedMap.includes('M14 3h7v7'))
        const blockedSubtitle=renderToStaticMarkup(createElement(ItineraryNotes,{note:'[連結文字](javascript:alert(1))'}))
        assert.ok(blockedSubtitle.includes('連結文字') && !blockedSubtitle.includes('<a '))
        const markdownText='# 集合資訊'+String.fromCharCode(10,10)+'**重點** 與 *提醒*'+String.fromCharCode(10,10)+'- 第一項'+String.fromCharCode(10)+'- [網站](https://example.com/info)'+String.fromCharCode(10,10)+'| 欄位 | 值 |'+String.fromCharCode(10)+'| --- | --- |'+String.fromCharCode(10)+'| A | B |'
        const markdownHtml=renderToStaticMarkup(createElement(MarkdownContent,{text:markdownText}))
        for(const markup of ['>集合資訊</h1>','<strong>重點</strong>','<em>提醒</em>','<ul>','<table>','>網站</span></a>']) assert.ok(markdownHtml.includes(markup),markup)
        const anchorText=['[交通](#交通方式)', '', '## 交通方式','第一段','','## 交通方式','第二段'].join(String.fromCharCode(10))
        const anchorHtml=renderToStaticMarkup(createElement(MarkdownContent,{text:anchorText}))
        const headingIds=[...anchorHtml.matchAll(/<h2 id="([^"]*)"[^>]*>/g)].map(match=>match[1])
        assert.equal(headingIds.length,2)
        assert.notEqual(headingIds[0],headingIds[1])
        assert.ok(anchorHtml.includes('href="#'+headingIds[0]+'"') && !anchorHtml.includes('target="_blank"'), 'Body section links remain local')
        const anotherAnchor=renderToStaticMarkup(createElement('div',null,createElement(MarkdownContent,{text:anchorText}),createElement(MarkdownContent,{text:anchorText})))
        const allHeadingIds=[...anotherAnchor.matchAll(/<h2 id="([^"]*)"[^>]*>/g)].map(match=>match[1])
        assert.equal(new Set(allHeadingIds).size,4, 'Different bodies and duplicate headings have unique IDs')
        const htmlAnchor=renderToStaticMarkup(createElement(MarkdownContent,{text:'<a href="#交通方式">交通</a><h2 id="unsafe">交通方式</h2>'}))
        assert.ok(htmlAnchor.includes('href="#itinerary-section-') && !htmlAnchor.includes('id="unsafe"'))
        const unsafeMarkdown=renderToStaticMarkup(createElement(MarkdownContent,{text:'[危險](javascript:alert(1)) <script>alert(1)</script>'}))
        assert.ok(!unsafeMarkdown.includes('href="javascript:') && !unsafeMarkdown.includes('<script>'))
        const codeMarkdown=renderToStaticMarkup(createElement(MarkdownContent,{text:'    <script>code</script>'}))
        assert.ok(codeMarkdown.includes('<pre><code>') && codeMarkdown.includes('&lt;script&gt;') && !codeMarkdown.includes('<script>'))
        const htmlText='<p>第一行<br>第二行<br/>第三行</p><strong>HTML重點</strong><a href="https://example.com/html" onclick="alert(1)">HTML官網</a><img src="https://example.com/photo.jpg" onerror="alert(1)"><script>alert(1)</script><iframe src="https://example.com"></iframe>'
        const htmlBody=renderToStaticMarkup(createElement(MarkdownContent,{text:htmlText}))
        assert.ok(htmlBody.includes('第一行<br/>第二行<br/>第三行') && htmlBody.includes('<strong>HTML重點</strong>'))
        assert.ok(htmlBody.includes('href="https://example.com/html"') && htmlBody.includes('>HTML官網</span>') && htmlBody.includes('src="https://example.com/photo.jpg"'))
        for(const unsafe of ['<script','<iframe','onclick','onerror','alert(1)']) assert.ok(!htmlBody.includes(unsafe),unsafe)
        const htmlSubtitle=renderToStaticMarkup(createElement(MarkdownContent,{text:'副標<br>仍為原文字',inline:true}))
        assert.ok(htmlSubtitle.includes('&lt;br&gt;') && !htmlSubtitle.includes('<br/>'), 'HTML support is limited to the body')
        const htmlRow={...data.tables['每日行程'][0],內文:htmlText}
        const htmlDetail=renderToStaticMarkup(createElement(ItineraryDetailsDialog,{row:htmlRow,subtitle:'',onClose(){}}))
        const htmlPdf=renderToStaticMarkup(createElement(Itinerary,{data:{...data,tables:{...data.tables,每日行程:[htmlRow]}}}))
        for(const rendered of [htmlDetail,htmlPdf]) assert.ok(rendered.includes('第一行<br/>第二行<br/>第三行') && !rendered.includes('<script'))
        const imageMarkdown=renderToStaticMarkup(createElement(MarkdownContent,{text:'![圖片](https://example.com/photo.jpg) ![危險](javascript:alert(1))'}))
        assert.ok(imageMarkdown.includes('src="https://example.com/photo.jpg"') && !imageMarkdown.includes('src="javascript:'))
        for(const category of ['三餐','活動','交通','購物']) {
          const categoryRow={...data.tables['每日行程'][0],類別:category,內文:'內容'}
          const categorized=renderToStaticMarkup(createElement(Itinerary,{data:{...data,tables:{...data.tables,每日行程:[categoryRow]}}}))
          assert.ok(categorized.includes(itineraryStyles.categoryCard) && categorized.includes('data-category="'+category+'"') && !categorized.includes('data-category-watermark') && categorized.includes('查看更多'))
        }
        const bodyRow={...data.tables['每日行程'][0],說明:'副標 [交通](https://example.com/transit)',類型:'交通',內文:markdownText}
        const bodyData={...data,tables:{...data.tables,每日行程:[bodyRow]}}
        const bodyHtml=renderToStaticMarkup(createElement(Itinerary,{data:bodyData}))
        assert.ok(bodyHtml.includes('查看更多') && bodyHtml.includes('aria-label="查看更多：搭機出發"'))
        assert.ok(bodyHtml.includes(itineraryStyles.clickableCard) && !itineraryHtml.includes(itineraryStyles.clickableCard), 'Only entries with a nonempty body have the card-wide button target')
        assert.ok(bodyHtml.includes('print-only') && bodyHtml.includes('<strong>重點</strong>'), 'PDF includes the Markdown body without opening a dialog')
        assert.ok(!itineraryHtml.includes('查看更多'), 'Legacy entries without a body do not show a view-more button')
        const nl=String.fromCharCode(10), escapedNl=String.fromCharCode(92)+'n'
        const multilineRow={...bodyRow,標題:['第一行',escapedNl,'第二行',nl,'第三行'].join(''),說明:['集合',escapedNl,'[官網](https://example.com/info)',nl,'準時'].join('')}
        const multilineHtml=renderToStaticMarkup(createElement(Itinerary,{data:{...bodyData,tables:{...bodyData.tables,每日行程:[multilineRow]}}}))
        assert.ok(multilineHtml.includes('>'+['第一行','第二行','第三行'].join(nl)+'</h4>'), 'Itinerary titles render actual and escaped line breaks')
        const multilineDialog=renderToStaticMarkup(createElement(ItineraryDetailsDialog,{row:multilineRow,subtitle:multilineRow['說明'],onClose(){}}))
        assert.ok(multilineDialog.includes(['第一行','第二行','第三行'].join(nl)) && multilineDialog.includes('集合'+nl+'<a') && multilineDialog.includes('準時'), 'Details retain title and subtitle line breaks around named links')
        const multilineSubtitle=renderToStaticMarkup(createElement(MarkdownContent,{text:multilineRow['說明'],inline:true}))
        assert.ok(multilineSubtitle.includes('集合'+nl+'<a') && multilineSubtitle.includes('href="https://example.com/info"') && multilineSubtitle.includes('官網'), 'Normalize before parsing to preserve Markdown link source positions')
        const multiTagRow={...bodyRow,類型:' 美食,交通,美食,, '}
        const multiTagHtml=renderToStaticMarkup(createElement(Itinerary,{data:{...bodyData,tables:{...bodyData.tables,每日行程:[multiTagRow]}}}))
        const multiTagOptions=multiTagHtml.match(/<select aria-label="行程標籤"[^>]*>(.*?)<[/]select>/)?.[1]
        assert.ok(multiTagOptions.includes('<option value="美食">美食</option>') && multiTagOptions.includes('<option value="交通">交通</option>') && !multiTagOptions.includes('value="美食,交通'), 'Split tag options across all dates')
        const multiTagDetail=renderToStaticMarkup(createElement(ItineraryDetailsDialog,{row:multiTagRow,subtitle:'',onClose(){}}))
        for(const html of [multiTagHtml,multiTagDetail]) {
          assert.equal((html.match(/<span class="badge [^"]*"[^>]*>美食<[/]span>/g)||[]).length,1)
          assert.equal((html.match(/<span class="badge [^"]*"[^>]*>交通<[/]span>/g)||[]).length,1)
          assert.ok(!html.includes('>美食,交通') && !html.includes('> 美食,交通'))
        }
        const tagColors=(html)=>new Map([...html.matchAll(/<span class="badge [^"]*" style="([^"]*)">([^<]*)<[/]span>/g)].map(match=>[match[2],match[1]]))
        const cardTagColors=tagColors(multiTagHtml), detailTagColors=tagColors(multiTagDetail)
        assert.ok(cardTagColors.get('交通') && cardTagColors.get('美食'))
        assert.notEqual(cardTagColors.get('交通'),cardTagColors.get('美食'), 'Categories use different colors')
        assert.equal(cardTagColors.get('交通'),detailTagColors.get('交通'), 'Card/PDF and details share the same tag color')
        assert.equal(cardTagColors.get('美食'),detailTagColors.get('美食'))
        const multiTagPicker=renderToStaticMarkup(createElement(ItineraryTagInput,{value:'',tags:['美食','交通'],onChange(){}}))
        const pickerTagColors=tagColors(multiTagPicker)
        assert.equal(cardTagColors.get('美食'),pickerTagColors.get('美食'), 'Tag picker uses the same full-trip palette')
        assert.equal(cardTagColors.get('交通'),pickerTagColors.get('交通'))
        const secondTagDetail=renderToStaticMarkup(createElement(ItineraryDetailsDialog,{row:{...bodyRow,類型:'交通'},allTags:['美食','交通'],subtitle:'',onClose(){}}))
        assert.equal(tagColors(secondTagDetail).get('交通'),cardTagColors.get('交通'), 'A single-tag detail keeps its assigned trip color')

        const detailHtml=renderToStaticMarkup(createElement(ItineraryDetailsDialog,{row:bodyRow,subtitle:bodyRow['說明'],onClose(){}}))
        for(const value of ['搭機出發','副標','>交通</span>','<strong>重點</strong>','關閉']) assert.ok(detailHtml.includes(value),value)
        assert.ok(!detailHtml.includes('aria-label="回到最上面"'), 'Back-to-top stays hidden at the initial top position')
        const escapedNotes=renderToStaticMarkup(createElement(ItineraryNotes,{note:'<script>alert(1)</script>'}))
        assert.ok(!escapedNotes.includes('<script>') && escapedNotes.includes('&lt;script&gt;'))
        const itineraryList=renderToStaticMarkup(createElement(ItineraryList,{trip,rows:data.tables['每日行程'],day:trip.start,busy:false,onDay(){},onDuplicate(){},onEdit(){},onRemove(){},onReorder(){}}))
        assert.ok(itineraryList.includes('調整「搭機出發」順序') && itineraryList.includes('編輯行程日期'))
        const firstEditorCard=itineraryList.slice(itineraryList.indexOf('<article'),itineraryList.indexOf('</article>'))
        assert.ok(firstEditorCard.indexOf('>複製</button>') < firstEditorCard.indexOf('>編輯</button>') && firstEditorCard.indexOf('>編輯</button>') < firstEditorCard.indexOf('>刪除</button>'), 'Copy precedes edit/delete within each itinerary row')

        const hiddenEditNotes=renderToStaticMarkup(createElement(ItineraryList,{trip,rows:[{...data.tables['每日行程'][0],說明:'編輯卡片不顯示這段備註',地點:'隱藏地點預覽',地圖網址:'https://maps.app.goo.gl/hidden'}],day:trip.start,busy:false,onDay(){},onDuplicate(){},onEdit(){},onRemove(){},onReorder(){}}))
        assert.ok(!hiddenEditNotes.includes('編輯卡片不顯示這段備註') && !hiddenEditNotes.includes('隱藏地點預覽') && !hiddenEditNotes.includes('maps.app.goo.gl/hidden'))
        assert.ok(!hiddenEditNotes.includes('data-no-drag') && hiddenEditNotes.includes('data-drag-handle="true"'), 'Only the handle captures dragging; card bodies use native scrolling')
        assert.ok(itineraryList.includes('<option value="all">全部日期</option>'))
        assert.ok(!itineraryList.includes('上移「') && !itineraryList.includes('下移「'), 'All viewports use drag handles')
        const allDates=renderToStaticMarkup(createElement(ItineraryList,{trip,rows:[data.tables['每日行程'][0]],day:'all',busy:false,onDay(){},onDuplicate(){},onEdit(){},onRemove(){},onReorder(){}}))
        assert.ok(allDates.includes('data-drop-date="2027-05-02"') && allDates.includes('D2 - 5/2(日)') && allDates.includes('尚未安排當日行程。'), 'Empty trip dates remain drop destinations')
        const allHandle=allDates.match(/<button[^>]*data-drag-handle="true"[^>]*>/)?.[0]
        assert.ok(allHandle && !allHandle.includes('disabled'), 'A single entry can move to another day')
        const onlyOne=renderToStaticMarkup(createElement(ItineraryList,{trip,rows:[data.tables['每日行程'][0]],day:trip.start,busy:false,onDay(){},onDuplicate(){},onEdit(){},onRemove(){},onReorder(){}}))
        assert.ok(onlyOne.match(/<button[^>]*data-drag-handle="true"[^>]*>/)?.[0].includes('disabled'), 'A single-day view with one entry has no other slot')
        assert.ok(!itineraryList.replace(/<[^>]*>/g,'').includes('I001') && !itineraryList.includes('行程ID'))
        assert.ok(!itineraryHtml.includes('出發航廈：') && !itineraryHtml.includes('抵達航廈：'))
        assert.ok(itineraryHtml.includes('class="'+bookingStyles['booking-stack']+'"') && !itineraryHtml.includes('class="two-column"'))
        const manyBookings={...data,tables:{...data.tables,航班:Array.from({length:3},(_,i)=>({...data.tables['航班'][0],航班ID:'A00'+(i+1)})),飯店:Array.from({length:3},(_,i)=>({...data.tables['飯店'][0],住宿ID:'H00'+(i+1)}))}}
        const manyBookingsHtml=renderToStaticMarkup(createElement(Itinerary,{data:manyBookings}))
        assert.ok(!itineraryHtml.includes('aria-label="航班切換"'), 'A single flight must not show pagination')
        assert.ok(manyBookingsHtml.includes('1/3') && manyBookingsHtml.includes('2/3') && manyBookingsHtml.includes('3/3'))
        assert.ok(manyBookingsHtml.indexOf('aria-label="航班切換"')<manyBookingsHtml.indexOf('</article>'), 'Pagination belongs inside the flight card')
        assert.ok(/aria-label="上一班航班"[^>]*disabled/.test(manyBookingsHtml))
        assert.ok(/aria-label="下一班航班"[^>]*disabled/.test(manyBookingsHtml))
        assert.ok(!manyBookingsHtml.includes('Page 1'))
        assert.equal(manyBookingsHtml.split(flightPageStyles.hidden).length-1,2, 'Only the first card is shown on screen; retain others for printing')
        assert.equal(renderToStaticMarkup(createElement(FlightPages,{rows:[],children:()=>null})), '')
        assert.equal(manyBookingsHtml.split(bookingStyles['detail-item']+' '+bookingStyles['booking-card']).length-1,6)
        assert.equal(manyBookingsHtml.split('class="'+bookingStyles['booking-section']+'"').length-1,2)
        assert.ok(manyBookingsHtml.indexOf('<h3>航班資訊</h3>')<manyBookingsHtml.indexOf('<h3>住宿資訊</h3>'))
        assert.equal(itineraryHtml.split(bookingStyles['detail-item']+' '+bookingStyles['booking-card']).length-1,data.tables['航班'].length+data.tables['飯店'].length)
        assert.ok(itineraryHtml.includes('class="'+bookingStyles['hotel-name']+'">範例飯店</strong>'))
        assert.ok(itineraryHtml.includes('class="'+bookingStyles['booking-details']+' '+bookingStyles['hotel-dates']+'"><p><small>入住</small><span>2027/05/01 15:00</span></p><p><small>退房</small><span>2027/05/03 12:00</span></p>'))
        const legacyStay={...data,tables:{...data.tables,飯店:data.tables['飯店'].map(row=>({...row,入住時間:'',退房時間:''}))}}
        const legacyStayHtml=renderToStaticMarkup(createElement(Itinerary,{data:legacyStay}))
        assert.ok(!legacyStayHtml.includes('undefined') && legacyStayHtml.includes('<small>入住</small><span>2027/05/01</span></p>'))
        assert.ok(itineraryHtml.includes('class="'+bookingStyles['hotel-photo']+'"></div>'), 'Missing hotel photos should leave an empty reserved space')
        const withPhoto={...data,tables:{...data.tables,飯店:data.tables['飯店'].map(row=>({...row,飯店圖片網址:'https://example.com/hotel.jpg'}))}}
        const photoHtml=renderToStaticMarkup(createElement(Itinerary,{data:withPhoto}))
        assert.ok(photoHtml.includes('src="https://example.com/hotel.jpg"') && photoHtml.includes('alt="範例飯店照片"'))
        const withBooking={...data,tables:{...data.tables,飯店:data.tables['飯店'].map(row=>({...row,訂房網站網址:'https://www.booking.com/hotel/example.html'}))}}
        const bookingHtml=renderToStaticMarkup(createElement(Itinerary,{data:withBooking}))
        assert.ok(bookingHtml.includes('href="https://www.booking.com/hotel/example.html"') && bookingHtml.includes('>訂房網站</span></a>'))
        const hotelIconLinks=[...bookingHtml.matchAll(/<a([ ][^>]*)>(.*?)<[/]a>/g)].filter(match=>match[2].includes('>訂房網站</span>')||match[2].includes('>Osaka</span>'))
        assert.equal(hotelIconLinks.length,2)
        for(const link of hotelIconLinks) {
          assert.ok(link[1].includes('class="'+iconLinkStyles.link+'"') && !link[1].includes('text-link'), link[1])
          assert.ok(link[2].includes('width="14"') && link[2].includes('<span>'))
        }
        assert.ok(bookingHtml.includes('>Osaka</span></a>') && bookingHtml.indexOf('>Osaka</span></a>')<bookingHtml.indexOf('>訂房網站</span></a>'))
        assert.ok(!itineraryHtml.includes('>訂房網站</span></a>'), 'Empty booking URLs should not create a link')
        const hotelDetails={...data,tables:{...data.tables,飯店:data.tables['飯店'].map(row=>({...row,電話:'+81 6 1234 5678',價格:'每晚 ¥12,000／含早餐',副標題:'車站步行 5 分鐘',備註:'入住時出示護照'}))}}
        const hotelDetailsHtml=renderToStaticMarkup(createElement(Itinerary,{data:hotelDetails}))
        assert.ok(hotelDetailsHtml.includes('<small>地址</small><span>日本大阪（範例地址）</span>'))
        assert.ok(hotelDetailsHtml.includes('<small>電話</small><a href="tel:+81612345678">+81 6 1234 5678</a>'))
        assert.ok(hotelDetailsHtml.includes('<small>價格</small><span>每晚 ¥12,000／含早餐</span>'))
        assert.ok(hotelDetailsHtml.includes('class="'+bookingStyles['hotel-subtitle']+'">車站步行 5 分鐘</p>'))
        assert.ok(hotelDetailsHtml.includes('<small>備註</small><span>入住時出示護照</span>'))
        assert.ok(hotelDetailsHtml.indexOf('<small>價格</small>')<hotelDetailsHtml.indexOf('<small>備註</small><span>入住時出示護照'))
        assert.ok(!itineraryHtml.includes('class="'+bookingStyles['hotel-subtitle']+'"'), 'Existing notes must not become the subtitle')
        assert.ok(!itineraryHtml.includes('<small>價格</small>'))
        const shortHotelMap={...data,tables:{...data.tables,飯店:data.tables['飯店'].map(row=>({...row,地圖網址:'https://maps.app.goo.gl/example'}))}}
        assert.ok(renderToStaticMarkup(createElement(Itinerary,{data:shortHotelMap})).includes('>Google Maps</span></a>'))
        const unsafeBooking={...data,tables:{...data.tables,飯店:data.tables['飯店'].map(row=>({...row,訂房網站網址:'javascript:alert(1)'}))}}
        assert.ok(!renderToStaticMarkup(createElement(Itinerary,{data:unsafeBooking})).includes('>訂房網站</span></a>'))
        const invalidPhoto={...data,tables:{...data.tables,飯店:data.tables['飯店'].map(row=>({...row,飯店圖片網址:'javascript:alert(1)'}))}}
        assert.ok(!renderToStaticMarkup(createElement(Itinerary,{data:invalidPhoto})).includes('javascript:'))
        const overnight = {...data,tables:{...data.tables,航班:[{...data.tables['航班'][0],出發時間:'2027-12-31T23:00',抵達時間:'2028-01-02T16:34'}]}}
        const overnightHtml = renderToStaticMarkup(createElement(Itinerary,{data:overnight}))
        assert.ok(overnightHtml.includes('class="'+bookingStyles['flight-card-heading']+'"><span>2027/12/31</span><span>範例航空 範例航班</span>'))
        assert.ok(overnightHtml.includes('16:34<span class="'+bookingStyles['flight-day-offset']+'"> (+2)</span>'))
        assert.ok(!itineraryHtml.includes(bookingStyles['flight-day-offset']) && !overnightHtml.includes('2028/01/02'))
        const flightDetails=renderToStaticMarkup(createElement(Itinerary,{data:{...data,tables:{...data.tables,航班:[{...data.tables['航班'][0],行李說明:'托運 20kg',備註:'請提早集合'}]}}}))
        assert.ok(flightDetails.includes('class="'+bookingStyles['booking-details']+'"><p><small>行李</small><span>托運 20kg</span></p><p><small>備註</small><span>請提早集合</span></p>'))
        const legacyFlights = {...data,tables:{...data.tables,航班:data.tables['航班'].map(row=>({...row,出發航廈:'',抵達航廈:'',航廈:'舊航廈 T3'}))}}
        assert.ok(renderToStaticMarkup(createElement(Itinerary,{data:legacyFlights})).includes('既有航廈資訊：舊航廈 T3'))
        assert.ok(itineraryHtml.includes('aria-label="匯出 PDF"') && itineraryHtml.includes('aria-label="行程日期"'))
        assert.ok(!itineraryHtml.includes('另存為 PDF') && !itineraryHtml.includes('匯出範圍'), 'Export options and hints belong in the dialog')
        const exportDialog=renderToStaticMarkup(createElement(PdfExportDialog,{dates:['2027-05-01','2027-05-02'],initialDates:['2027-05-02'],onClose(){},onConfirm(){}}))
        assert.ok(exportDialog.includes('2027/05/01') && exportDialog.includes('2027/05/02') && exportDialog.includes('另存為 PDF'))
        assert.equal((exportDialog.match(/checked=""/g)||[]).length,1)
        const noSelection=renderToStaticMarkup(createElement(PdfExportDialog,{dates:['2027-05-01'],initialDates:[],onClose(){},onConfirm(){}}))
        assert.ok(noSelection.includes('disabled=""') && noSelection.includes('請至少選擇一個日期'))
        const noDates=renderToStaticMarkup(createElement(PdfExportDialog,{dates:[],initialDates:[],onClose(){},onConfirm(){}}))
        assert.ok(noDates.includes('尚無每日行程') && !noDates.includes('disabled=""'))
        const sharingProps={spreadsheetId:'sheet-id',loginBusy:false,onBusy(){},onLogin(){},onExpired(){}}
        assert.equal(renderToStaticMarkup(createElement(GuideSharing,{...sharingProps,session:null})), '')
        assert.equal(renderToStaticMarkup(createElement(GuideSharing,{...sharingProps,session:manager})), '')
        const sharing=renderToStaticMarkup(createElement(GuideSharing,{...sharingProps,session:{...session,scopes:[DRIVE_FILE_SCOPE]}}))
        assert.ok(sharing.includes('同步導遊編輯權') && !sharing.includes(session.token))
        const needsScope=renderToStaticMarkup(createElement(GuideSharing,{...sharingProps,session}))
        assert.ok(needsScope.includes('授權同步導遊編輯權'))
        const closeButton=renderToStaticMarkup(createElement(CloseButton,{label:'關閉編輯',disabled:true,onClick(){}}))
        assert.ok(closeButton.includes('aria-label="關閉編輯"') && closeButton.includes('<svg') && closeButton.includes('disabled=""'))
        assert.ok(!closeButton.includes('>關閉'))
        const actions=renderToStaticMarkup(createElement(TripHeaderActions,{busy:false,onRefresh(){}}))
        assert.ok(actions.includes('所有旅程') && actions.includes('aria-label="重新讀取旅程"') && actions.includes('class="icon-button"') && actions.includes('class="'+iconLinkStyles.link+'"'))
        assert.ok(!actions.includes('<time') && !actions.includes('更新資料'))
        const busyActions=renderToStaticMarkup(createElement(TripHeaderActions,{busy:true,onRefresh(){}}))
        assert.ok(busyActions.includes('disabled=""'))
        assert.ok(renderToStaticMarkup(createElement(Tasks, {data})).includes('7 天內到期'))
        let storageReads = 0
        window.sessionStorage = {getItem() { storageReads++; return JSON.stringify({draft:{旅程名稱:'舊的未儲存內容'}}) }}
        const freshForm = renderToStaticMarkup(createElement(CatalogEditor, {target:{trip:null},catalogId:'catalog',before:demo['旅程清單'],session,loginBusy:false,authError:'',...handlers}))
        assert.equal(storageReads,0,'Forms must not load any saved draft')
        assert.ok(!freshForm.includes('舊的未儲存內容') && !freshForm.includes('草稿'))
        assert.ok(freshForm.includes('建立並填入 ID'))
        delete window.sessionStorage
        const pickerTags=renderToStaticMarkup(createElement(ItineraryTagInput,{value:'景點',tags:['交通','景點','自由活動'],onChange(){}}))
        assert.ok(pickerTags.includes('aria-label="標籤"') && pickerTags.includes('aria-label="選擇既有標籤"') && pickerTags.includes('aria-expanded="false"') && pickerTags.includes('popover="auto"'))
        const selectedTagButton=[...pickerTags.matchAll(/<button[^>]*>/g)].map(match=>match[0]).find(button=>button.includes('aria-pressed="true"'))
        assert.ok(selectedTagButton && selectedTagButton.includes('disabled'), 'Existing tags already in the input cannot be added twice')
        assert.ok(pickerTags.includes('>交通</span>') && pickerTags.includes('>自由活動</span>'))
        const emptyTagPicker=renderToStaticMarkup(createElement(ItineraryTagInput,{value:'',tags:[],onChange(){}}))
        assert.ok(emptyTagPicker.includes('尚無既有標籤') && emptyTagPicker.includes('aria-label="標籤"'))
        const unsafeTagPicker=renderToStaticMarkup(createElement(ItineraryTagInput,{value:'',tags:['<script>alert(1)</script>'],onChange(){}}))
        assert.ok(!unsafeTagPicker.includes('<script>') && unsafeTagPicker.includes('&lt;script&gt;'))
        const editingHandlers = {onLogin(){},onExpired(){},onBusy(){},onSaved(){},onCancel(){},onSave(){}}
        assert.equal(renderToStaticMarkup(createElement(TripEditing, {trip,tab:'overview',session:null,loginBusy:false,...editingHandlers})), '')
        const editingTools = renderToStaticMarkup(createElement(TripEditing, {trip,tab:'overview',session,loginBusy:false,...editingHandlers}))
        for(const label of ['編輯進度','編輯行程','編輯帳務']) assert.ok(editingTools.includes(label))
        for(const entity of ['團員','開團待辦','每日行程','航班','飯店','公積金','行前費用','收款']) {
          const form = renderToStaticMarkup(createElement(TripForm,{trip,book:demo,entity,row:null,busy:false,canEditIds:true,...editingHandlers}))
          assert.ok(form.includes('儲存') && form.includes('取消'))
          for (const label of form.matchAll(/<label[^>]*>(.*?)<[/]label>/g)) {
            if (/<(?:input|select|textarea)[^>]*required=/.test(label[1])) assert.ok(label[1].includes('class="required-mark"'), entity+' required fields must show an asterisk')
          }
          assert.ok(!/type="(?:date|datetime-local|time)"/.test(form), 'Editors must use custom pickers with editable text and 24-hour time')
          assert.ok(!form.includes(session.token) && !form.includes('草稿'))
          const defaultDate=['公積金','行前費用','收款'].includes(entity) ? pickerInputDisplay(dateInTimezone(new Date(),'Asia/Taipei')) : ''
          for(const input of form.matchAll(/<input[^>]*aria-haspopup="dialog"[^>]*>/g)) assert.ok(input[0].includes('value="'+defaultDate+'"'), entity+' must use its confirmed initial date rule')
          if(entity==='團員') assert.ok(!form.includes('排序'), 'Member editor must not expose the legacy order field')
          if(entity==='開團待辦') assert.ok(form.includes('負責人') && form.includes('<select'))
          if(entity==='飯店') assert.ok(form.includes('入住時間') && form.includes('退房時間') && form.includes('飯店圖片網址') && form.includes('訂房網站') && form.includes('價格') && form.includes('副標題'))
          if(entity==='每日行程') { assert.ok(form.includes('類別') && ['未分類','三餐','活動','交通','購物'].every(category=>form.includes('<option>'+category+'</option>') || form.includes('>'+category+'</option>'))); assert.ok(form.includes('選擇既有標籤') && ['交通','住宿','景點','自由活動'].every(tag=>form.includes('>'+tag+'</span>')), 'Tag picker includes saved tags from every day'); const timeInput=form.match(/<input[^>]*aria-label="時間"[^>]*>/)?.[0]; assert.ok(timeInput && !/readonly/i.test(timeInput), 'Daily itinerary time must support typing alongside the wheel'); for(const field of ['關聯航班','關聯飯店','結束時間','排序','地點','地圖網址']) assert.ok(!form.includes(field)); for(const field of ['日期','時間','標題','副標','內文','標籤']) assert.ok(form.includes(field)); assert.ok(form.includes('<select') && form.includes('D3 - 5/3(一)')); }
          if(entity==='航班') {assert.ok(form.includes('出發航廈') && form.includes('抵達航廈'));assert.ok(form.includes('出發當地時間') && form.includes('抵達當地時間'));assert.ok(!form.includes('時差'));}
          if(entity==='公積金') { assert.ok(form.includes('每人收款金額') && form.includes('checkbox') && form.includes('participant-options')); assert.ok(form.includes('>全選</button>'), 'Fund participants must offer select all'); assert.ok(form.includes('value="儲值"') && form.includes('>收款</option>')); assert.ok(!form.includes('交易金額由個人金額加總')); }
          if(entity==='行前費用') { assert.ok(form.includes('實際刷卡金額') && form.includes('TWD')); assert.ok(form.includes('participant-options') && form.includes('實際參與者') && form.includes('>全選</button>') && !form.includes('participant-amounts'), 'New pretrip expenses select participants without individual amount inputs'); }
          if(entity==='收款') assert.ok(form.includes('繳款團員') && form.includes('加入收款項目') && form.includes('participant-options') && form.includes('>全選</button>'), 'New collection batches allow member selection')
        }
        const fundExpenseRow = {...data.tables['公積金交易'][0],類型:'支出'}
        const fundExpenseForm=renderToStaticMarkup(createElement(TripForm,{trip,book:demo,entity:'公積金',row:fundExpenseRow,busy:false,canEditIds:true,...editingHandlers}))
        const categorySelect=fundExpenseForm.match(/分類<span[^>]*>.*?<[/]span><[/]span><select[^>]*>(.*?)<[/]select>/)?.[1]
        assert.ok(categorySelect, 'Fund expense category must be a select')
        for(const category of ['交通','餐飲','住宿','活動','小費','其他']) assert.ok(categorySelect.includes('>'+category+'</option>'))
        for(const [entity,sheet] of [['團員','團員'],['開團待辦','開團待辦'],['每日行程','每日行程'],['航班','航班'],['飯店','飯店'],['公積金','公積金交易'],['行前費用','支出明細'],['收款','收款明細']]) {
          const headers = demo[sheet][0], row=Object.fromEntries(headers.map((key,index)=>[key,String(demo[sheet][1][index]??'')]))
          const form = renderToStaticMarkup(createElement(TripForm,{trip,book:demo,entity,row,busy:false,canEditIds:true,...editingHandlers}))
          assert.ok(form.includes('readOnly') || form.includes('readonly'))
          assert.ok(!form.includes('undefined') && !form.includes('NaN'))
          const dateKey = {開團待辦:'截止日期',每日行程:'日期',飯店:'入住日期',公積金:'日期',行前費用:'日期',收款:'收款日期',航班:'出發時間'}[entity]
          if(dateKey && row[dateKey]) assert.ok(form.includes('value="'+(entity==='每日行程'?row[dateKey]:pickerInputDisplay(entity==='航班'?row[dateKey].slice(0,16):row[dateKey]))+'"'), 'Editing must preserve the existing date')
          if(entity==='公積金'||entity==='行前費用'){ assert.ok(!/<label>金額<input/.test(form)); assert.ok(form.includes(entity==='公積金'?'pattern="[0-9]+"':'pattern="-?[0-9]+"')); assert.ok(form.includes('aria-label=')); }
        }
        for(const entity of ['團員','開團待辦','每日行程','航班','飯店','公積金','行前費用','收款']) {
          const form=renderToStaticMarkup(createElement(TripForm,{trip,book:demo,entity,row:null,busy:false,canEditIds:false,...editingHandlers}))
          assert.ok(!form.includes(' ID') && !form.includes('（A001）') && !form.includes('（H001）') && !form.includes('（M001）'), entity+' should hide internal identifiers')
          assert.ok(form.includes('儲存') && form.includes('取消'))
        }
        assert.ok(!expenseHtml.includes('收款批次：'))
        const superExpenses=renderToStaticMarkup(createElement(Expenses,{data,showIds:true}))
        assert.ok(superExpenses.includes('收款批次：B001'))
        const managerTools=renderToStaticMarkup(createElement(GuideTools,{session:manager,sampleHref:'/demo/T001'}))
        assert.ok(managerTools.includes('查看範例') && !managerTools.includes('試算表範本與設定方式') && !managerTools.includes('網站設定教學'))
        const picker = renderToStaticMarkup(createElement(DatePicker,{label:'日期',value:'',start:trip.start,onChange(){throw new Error('Opening must never set a value')}}))
        assert.ok(picker.includes('value=""') && picker.includes('aria-label="'+trip.start.replaceAll('-','/')+'"'))
        assert.ok(picker.includes('popover="auto"') && picker.includes('取消'))
        for(const type of ['time','datetime-local']) {
          const form = renderToStaticMarkup(createElement(DatePicker,{label:'時間',type,value:type==='time'?'23:05':'2027-04-22T23:05',onChange(){}}))
          assert.ok(form.includes('23:05') && form.includes('HH:mm') && !form.includes('type="time"'))
        }
        assert.ok(picker.includes('選擇年份與月份'))
        const wheels = renderToStaticMarkup(createElement(TimeWheel,{value:'23:59',active:false,onChange(){throw new Error('Rendering wheels must not commit a value')}}))
        assert.equal((wheels.match(/role="listbox"/g)||[]).length,2)
        assert.equal((wheels.match(/role="option"/g)||[]).length,84)
        assert.ok(!wheels.includes('<input') && wheels.includes('>00<') && wheels.includes('>23<') && wheels.includes('>59<'))
        const facts=renderToStaticMarkup(createElement(TripFacts,{timezone:'UTC+8',rate:4.5,currency:'JPY'}))
        assert.ok(facts.includes('匯率：1 TWD = 4.5 JPY') && facts.includes('時差：+0 小時'))
        assert.equal((facts.match(/<svg/g)||[]).length,2)
        assert.ok(!facts.includes('<time') && !facts.includes('目的地現在'))
        assert.ok(!itineraryHtml.includes('旅程預設時區') && !itineraryHtml.includes('<small>UTC'), 'Timezones should appear through title differences rather than individual itinerary entries')
        const emptyBook = Object.fromEntries(Object.entries(demo).map(([key, rows]) => [key, key === '旅程設定' ? rows : rows.slice(0, 1)]))
        const empty = parseTrip(trip, emptyBook)
        for (const component of [Overview, Itinerary, Fund, Expenses, Tasks]) {
          assert.doesNotThrow(() => renderToStaticMarkup(createElement(component, { data: empty, routeRoot: '/' })))
        }
        for (const timezone of ['UTC+05:30', 'UTC-03:30', 'UTC']) {
          for (const component of [Overview, Itinerary, Fund, Expenses, Tasks])
            assert.doesNotThrow(() => renderToStaticMarkup(createElement(component, { data: { ...data, timezone }, routeRoot: '/' })))
        }
        assert.equal(tripSheets.length, 11)
        const offlineTabs = [['overview','總覽'],['itinerary','行程'],['fund','公積金'],['expenses','支出'],['tasks','進度']]
        const snapshot = createSnapshot(data, 'catalog', new Date('2027-04-01T03:04:00Z'))
        const offlineProps = { snapshot, tabs: offlineTabs, routeRoot: '/trip/T001', onRetry() {} }
        const offlineOverview = renderToStaticMarkup(createElement(OfflineTrip, { ...offlineProps, tab: 'overview' }))
        assert.ok(offlineOverview.includes('離線中') && offlineOverview.includes('無法確認這趟旅程是否已停止公開'))
        assert.ok(!offlineOverview.includes('準備進度') && !offlineOverview.includes('公積金現金餘額'))
        const offlineItinerary = renderToStaticMarkup(createElement(OfflineTrip, { ...offlineProps, tab: 'itinerary' }))
        assert.ok(offlineItinerary.includes('旅遊行程'))
        for (const tab of ['fund', 'expenses', 'tasks'])
          assert.ok(renderToStaticMarkup(createElement(OfflineTrip, { ...offlineProps, tab })).includes('需要連網'))
        assert.ok(renderToStaticMarkup(createElement(OfflineTrip, { ...offlineProps, snapshot: null, tab: 'overview' })).includes('請先連網'))
        console.log('All five pages render with populated and empty data; no invalid monetary values.')
      `,
    },
    outfile: path.join(target, "check.cjs"),
    bundle: true,
    platform: "node",
    format: "cjs",
    define: { "import.meta.env": JSON.stringify({ BASE_URL: "/",VITE_GOOGLE_CLIENT_ID:"test-client",VITE_GUIDE_EMAILS:'["guide@example.com","manager@example.com"]' }) },
  });
  await import(pathToFileURL(path.join(target, "check.cjs")).href);
} finally {
  await rm(target, { recursive: true, force: true });
}
