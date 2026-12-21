# Viewer architecture

## Mục tiêu

Kiến trúc đích lấy các ranh giới quan trọng của OHIF làm tham chiếu
(`platform`, `extensions`, `modes`) nhưng vẫn giữ ứng dụng trong một package
Next.js. Giai đoạn này ưu tiên tính tương thích: thiết lập public API và
dependency boundary trước, sau đó chuyển implementation từng phần mà không làm
thay đổi giao diện hay hành vi viewer.

## Các layer hiện tại

```text
src/app                         Next.js routes và application bootstrap
src/modes                       Workflow composition theo route/use case
src/extensions                  Các capability có thể thay thế hoặc tái sử dụng
src/platform/core               Domain, contracts, services và runtime thuần TypeScript
src/platform/ui                 UI primitives, shell, feedback và theme
src/features                    Workflow ngoài viewer: auth, studies, patients
src/server                      Filesystem/backend implementation chỉ chạy trên server
src/config                      Runtime configuration dùng chung
src/lib, src/hooks, src/context Compatibility layer trong thời gian di trú
```

Vai trò của từng layer:

- `platform/core` là phần lõi trung lập framework. Nó không biết React, Next.js,
  Cornerstone, DOM, filesystem hay implementation của extension.
- `platform/ui` chứa UI dùng chung. React được phép ở layer này, nhưng
  business state, PACS access và Cornerstone lifecycle không thuộc về UI
  primitives.
- `extensions` cung cấp implementation cho capability. Hiện có default UI,
  Cornerstone, DICOM SR và static-DICOM data source. Code phụ thuộc vendor phải
  được giữ bên trong extension tương ứng.
- `modes` chỉ composition các extension, runtime và layout policy thành một
  workflow. `basic-viewer` là mode hiện tại.
- `app` chuyển URL/HTTP/Next.js lifecycle thành lời gọi tới mode hoặc
  feature; route không sở hữu viewer business logic.
- `server` sở hữu Node/filesystem access. Browser source không được import
  layer này.
- `features` sở hữu các use case không phải extension của viewer, ví dụ study
  list, patient lookup và authentication.

## Hướng dependency được phép

Dependency chỉ được đi theo hướng sau:

```text
app routes ---> modes --------------------> platform/core
     |             |                              ^
     |             +------> extensions -----------+
     |                          |
     +------> features          +------> platform/ui
     |
     +------> app/api ------> server

browser data flow:
mode/feature -> static-dicom data source -> /api/* -> server/dicom-manifest
```

Quy tắc cụ thể:

1. `platform/core` chỉ import nội bộ `platform/core` hoặc dependency thuần
   TypeScript không gắn framework. Cấm React, Next.js, Cornerstone,
   `extensions`, `components`, `hooks`, `server`, `window`, `document` và `fs`.
2. Mode và code ngoài extension import public API của extension, không import
   implementation sâu. Server-safe mode metadata được phép import explicit
   `manifest` entry point để không kéo client-only Cornerstone code vào RSC graph.
3. Cornerstone imports và Cornerstone-specific types về đích chỉ tồn tại trong
   `extensions/cornerstone`. Core contracts dùng generic mount target và canonical
   domain types.
4. Chỉ `src/server`, `src/app/api` và facade server deprecated được import
   `@/server/*`.
5. Viewer route import `@/modes/basic-viewer`, không import legacy
   `components/Viewer/Viewer` trực tiếp.
6. Cross-layer consumer dùng `index.ts` public API. Deep import chỉ được dùng
   nội bộ trong chính layer/capability đó.

Chạy guard thủ công bằng:

```bash
node scripts/check-architecture.mjs
```

## Canonical public APIs

### `@/platform/core`

Public root xuất:

- Canonical DICOM domain: `DicomStudy`, `DicomSeries`, `DicomInstance`,
  `DisplaySet`, `RegisteredDisplaySet`, `Measurement`, `ViewportSnapshot`.
- Contracts: `StudyDataSource`, `SopClassHandler`, `ViewportService`,
  `MeasurementService`, `Disposable`.
- Services: `DisplaySetService`, `CommandManager`,
  `InMemoryMeasurementService`, `MeasurementList` (danh sách measurement của
  một `MeasurementService` dưới dạng external store cho UI).
- Per-viewer lifecycle boundary: `ViewerRuntime`.

Domain model không được khai báo lại trong component, hook, HTTP client hay
Cornerstone adapter.

### `@/extensions/static-dicom-data-source`

Public root xuất `staticDicomDataSource`, `createStaticDicomDataSource`, extension
manifest/ID và các named function tương thích. `staticDicomDataSource` implement
`StudyDataSource` và giữ request de-duplication/cache của browser data access.

### `@/extensions/cornerstone`

Public root là seam duy nhất cho Cornerstone bootstrap, stack SOP handler, viewport,
tools, measurements và Cornerstone command schema. Trong giai đoạn compatibility,
một số export vẫn trỏ tới implementation cũ; consumer mới vẫn phải import qua
public root này.

### `@/extensions/default` và `@/extensions/dicom-sr`

`default` xuất viewer layout, toolbar và panel UI. `dicom-sr` xuất SR manifest,
runtime facade và SR UI. SR về đích sử dụng canonical measurements thay vì đọc
Cornerstone global annotation state trực tiếp.

SR có sẵn trong study (series modality `SR`, TID 1500) được liệt kê và mở như
SR tạo trong phiên: `useSeriesLoader` trả thêm danh sách file SR (hàm thuần
`listStudyReports`, mỗi instance một mục) và SOP Instance UID của từng ảnh;
`useSrExport` đọc mỗi file một lần cho mỗi study (`runtime/studyReports`), tìm
series ảnh chứa mọi ảnh SR tham chiếu (hàm thuần `findReportSource`), load
các ảnh đó trước (hydration đổi tọa độ SR qua metadata của ảnh, mà static data
source chỉ có khi ảnh đã load), rồi đăng ký qua cùng đường với SR tạo trong
phiên. Series chỉ có một SR dùng Series Instance UID làm id; series có nhiều
SR cho mỗi instance id `<series>:<SOP Instance UID>` và nhãn kèm instance
number. Id này chỉ là khóa của danh sách SR và của `reportSeriesUID` trên
measurement, không được tra như series thật. SR không mở được (không tải
được, không phải TID 1500, thuộc study khác, hoặc không series ảnh nào chứa đủ
ảnh nó tham chiếu) bị bỏ khỏi danh sách. Khi mọi SR của study đã tải xong,
`useSrExport` gọi `onStudyReportsSkipped` một lần với các SR bị bỏ, và mode hiện
một toast cảnh báo nêu tên chúng cùng lý do, mỗi lý do một lần
(`notifyStudyReportsSkipped`, nội dung từ hàm thuần
`describeSkippedStudyReports`, có unit test).

### `@/modes/basic-viewer`

Mode xuất `BasicViewer`, `basicViewerMode` và runtime factory. Mỗi viewer
mount tạo một runtime riêng (`useBasicViewerRuntime`), dispose khi unmount;
`createBasicViewerRuntime` đăng ký static data source, stack SOP handler,
viewport service của Cornerstone extension (`StackViewportService`, xem Tiến
độ) và các lệnh viewport (`registerViewportCommands`: Rotate, Flip, Invert,
Reset View và `viewport.setImageIndex` cho pane theo `viewportId`, có unit
test). Toolbar chạy bốn lệnh đầu qua `runtime.commands` trên pane đang active,
nên pane chính và pane phụ đi cùng một đường. Thanh cuộn của mọi pane gọi
`viewport.setImageIndex`, lệnh này đi qua viewport service (service sở hữu mọi
pane) để snapshot của pane đổi theo; service chuyển ảnh bằng
`lib/viewer/imageNavigation` (`jumpToSlice`, dự phòng `setImageIdIndex`).
Trạng thái Invert trên toolbar là của pane đang active, đọc từ viewport
(`useViewportInvert`) thay vì giữ riêng cho từng loại pane.
Invert vẫn dùng được khi đang mở SR, như định nghĩa menu (`disabledForSR:
false`); trước đây pane phụ khóa nó. Next.js viewer
route import trực tiếp client entry `BasicViewer.tsx` để giữ RSC graph sạch.
Implementation hiện tại đã nằm trong mode; đường dẫn
`components/Viewer/Viewer.tsx` chỉ còn là compatibility facade.

### `@/server/dicom-manifest`

Public server root xuất `getDicomIndex`, `getStudySummaries`, `getStudySummary`,
`getSeriesForStudy` và manifest DTO types. Filesystem, manifest normalization và mtime
cache chỉ tồn tại sau boundary này.

### `@/platform/ui`

Public root xuất app shell, feedback, theme và primitives dùng chung. UI không
được trở thành data source hoặc service locator.

## Compatibility facades

Facade cho phép chuyển import path trước khi chuyển implementation:

- `src/lib/pacs/services.ts` re-export static-DICOM extension.
- `src/lib/pacs/dicomIndex.ts` re-export server manifest boundary và chỉ được
  giữ cho server callers cũ.
- Các root trong `extensions/cornerstone`, `extensions/default` và
  `extensions/dicom-sr` hiện re-export một số component/hook cũ.
- `components/Viewer/Viewer.tsx` re-export `BasicViewer` để giữ import path cũ.
- `hooks/useSeriesLoader.ts` và `hooks/useBatchedFrameState.ts` re-export các
  application hooks hiện đã thuộc `modes/basic-viewer/application`.
- Type aliases như `Study`, `Series`, `Instance`, `DisplaySet` và
  `AnnotationMeasurement` giữ structural compatibility với canonical core types.

Facade không phải vị trí để thêm logic mới. Nó phải mỏng, có thể deprecated
và được xóa sau khi không còn consumer.

## Chính sách migration: không đổi UI, không đổi behavior

Mỗi bước migration kiến trúc phải tuân thủ:

- Không thay JSX structure, CSS class, interaction, tool binding, loading state,
  measurement semantics, SR output hay URL contract trừ khi có yêu cầu sản phẩm
  riêng.
- Tạo canonical contract/public root trước; chuyển consumer theo nhóm nhỏ; chỉ
  sau đó mới chuyển ownership của implementation.
- Khi chuyển implementation, facade cũ phải delegate hoặc re-export implementation
  mới. Không duy trì hai state store, hai cache hay hai lifecycle song song.
- Giữ nguyên public function signatures trong giai đoạn compatibility. API canonical
  mới có thể được thêm song song.
- Server/client split phải explicit: browser gọi HTTP data source; chỉ API route gọi
  filesystem repository.
- Mỗi bước phải chạy TypeScript, lint/build phù hợp và architecture guard.
  Thay đổi lifecycle Cornerstone cần thêm smoke test viewer trước khi xóa fallback.

## Kiểm thử

- `yarn verify`: architecture guard, ESLint, TypeScript và unit test
  (`yarn test:unit`). Unit test là các suite `node:test` trong `scripts/unit/`,
  chạy thẳng source TypeScript trên Node 24 qua loader `scripts/unit/loader.mjs`
  (map alias `@/`, thay Cornerstone core/tools bằng stub). Logic thuần nên được
  tách khỏi hook/component để test được theo cách này.
- `yarn test:cdp`: chạy toàn bộ browser regression trong Chrome headless qua
  Chrome DevTools Protocol (`scripts/run-cdp-tests.mjs`, harness chung
  `scripts/lib/cdp-harness.mjs`). Runner dùng lại viewer ở `VIEWER_ORIGIN` và
  Chrome ở `CDP_ORIGIN` nếu đang chạy; nếu không thì tự bật `next dev` và Chrome
  (theo port của hai biến này), rồi tắt chúng khi xong. Viewer được coi là đang
  chạy khi `/` trả lời bất kỳ mã HTTP nào, không đi theo redirect: trang đích
  của redirect có thể compile lâu hơn timeout 3 s. `next dev` của runner
  build vào `.next-cdp` (`NEXT_DIST_DIR`, đọc trong `next.config.ts`): một
  `yarn dev` bật trong cùng checkout lúc regression đang chạy sẽ ghi lại
  `.next/dev` và làm trang của regression reload. `--list` liệt kê các
  regression, `--only a,b` chạy một nhóm, `--jobs N` chạy N regression cùng
  lúc (mỗi regression có browser context và thư mục download riêng). CI dùng
  `--jobs 2`: với SwiftShader, phần regression giảm từ khoảng 255 s xuống
  133 s, còn `--jobs 3` không nhanh hơn. Chạy trên bản production
  (`next build` + `next start`) cũng không nhanh hơn (133 s so với 131 s): thời
  gian nằm ở render và decode bằng SwiftShader, không ở chế độ dev. CI vì thế
  vẫn dùng `next dev`, để regression còn chạy React StrictMode.
- Chrome mặc định render WebGL bằng SwiftShader (chạy được khi không có GPU,
  như trên CI). `--gpu` dùng GPU thật: nhanh hơn khoảng 3 lần và làm lộ các
  timing race mà SwiftShader che đi.
- CI (`.github/workflows/ci.yml`) chạy `verify`, `build` và `test:cdp` cho mỗi
  push lên `main` và mỗi pull request; khi regression lỗi, log được upload thành
  artifact `cdp-logs`. Runner in thời gian của từng bước setup (viewer, Chrome,
  warm-up) và từng regression; trên CI, bảng này nằm trong job summary và trong
  một annotation `CDP timings` (log của job cần quyền admin mới tải được, còn
  annotation thì ai đọc repo cũng xem được).
- Lần load đầu sau khi `next dev` khởi động có thể nhận chunk worker decode
  (~1 MB) đang ghi dở; các worker báo `SyntaxError` và không bao giờ trả về lần
  decode đầu tiên. Đây là race của dev server; bản production không bị.
  `lib/cornerstone/decodeWorkerHealth` theo dõi các worker cho tới khi mỗi
  worker trả lời lần đầu: worker báo lỗi trước đó thì khi chạy dev trang tự
  reload một lần (tối đa một lần mỗi 60 giây, mốc lưu trong `sessionStorage`),
  còn lại thì log lỗi. Runner vẫn tải viewer một lần trước khi chạy regression
  và reload nếu ảnh đầu tiên không hiện, làm đường dự phòng.
- Thay đổi lifecycle Cornerstone (attach, readiness, resize, camera) phải pass
  `test:cdp` cả mặc định lẫn `--gpu`.
- Harness coi một pane là sẵn sàng khi ảnh hiện tại đã thực sự hiển thị
  (`getCornerstoneImage()`), không chỉ khi `viewportStatus` là `rendered`:
  status đó cũng có sau một lần vẽ khi ảnh đầu tiên của stack còn đang nạp.
- Harness chặn download trong browser context của nó (tạo SR sẽ tải file
  xuống), nên regression không ghi file vào thư mục download của người dùng.
  Card measurement có `aria-pressed` khi đang được chọn.
- Preflight của harness thử lại tối đa ba lần khi viewer chưa trả lời trong
  15 s (`next dev` đang compile hoặc máy đang bận), thay vì fail regression;
  viewer trả lỗi HTTP thì vẫn fail ngay.
- Khi một regression fail, harness in thêm ngay dưới dòng lỗi: trang đã mở bao
  lâu và document của nó bao nhiêu tuổi (document trẻ hơn nhiều nghĩa là trang
  đã reload), các message `[HMR]`, `[Fast Refresh]` và `[viewer]` trên console
  (mỗi lần tải document có một `[HMR] connected`; viewer log `[viewer]` trước
  khi tự reload vì worker decode lỗi), và lỗi runtime của trang. Một lần
  `resize` fail trên SwiftShader (pane 2 mất, primary rộng 1100 px và fit như bố
  cục 1×1, tức cả viewer đã về trạng thái ban đầu sau khi đã hiện đủ 1×2) không
  chẩn đoán được vì thiếu các thông tin này; sáu lần chạy lại trên SwiftShader
  không tái hiện.
- Cuối mỗi lần chạy, runner liệt kê các file nguồn (`src/`, `next.config.ts`,
  `package.json`, `tsconfig.json`) bị sửa trong lúc chạy, vì `next dev` rebuild
  và reload trang đang test mỗi khi có file đổi. Một lần SwiftShader chỉ qua
  11/17 vì một phiên khác sửa các file đăng nhập trong cùng checkout giữa
  chừng: failure context cho thấy `[Fast Refresh] rebuilding` và document trẻ
  hơn trang khoảng 25 s. Chạy lại khi không còn ai sửa file thì qua 17/17.
- Cornerstone tools coi lần nhả chuột trong vòng 200 ms sau khi nhấn là click
  (`MOUSE_CLICK`), không phải `MOUSE_UP`. `page.drag` của harness nhanh hơn thế;
  bước nào cần `MOUSE_UP` (pane chính chỉ nhớ Window/Level khi nhả chuột) phải
  giữ chuột lâu hơn, như `toolbar-actions`.
- Dữ liệu mẫu toàn ảnh vuông và mọi cặp series cùng frame of reference, nên
  runner tự tạo một study MR tổng hợp trước khi chạy
  (`scripts/generate-cdp-fixtures.mjs`): series 512×256, hai series khác
  frame of reference và một SR đo Length trên ảnh 1 và 4 của Frame A
  (`scripts/fixtures/cdp-fixture-report.dcm`, do chính viewer export một lần
  rồi đặt nhãn; nó tham chiếu ảnh bằng UID cố định của generator). Generator
  còn chép SR đó thành một series hai instance, một SR tham chiếu ảnh không có
  trong study và một SR dùng template khác TID 1500 (hai SR này để kiểm tra
  toast cảnh báo gộp). Tất cả ghi vào
  `public/cdp-fixtures/` (gitignored) kèm manifest
  riêng do `generate-dicom-manifest.mjs --input --output` tạo. Server chỉ thêm
  study này khi `DICOM_FIXTURE_MANIFEST` trỏ tới manifest đó; runner đặt biến
  này cho `next dev` nó tự bật, nên dữ liệu demo, production và `yarn dev`
  không đổi. Khi dùng lại một viewer không có study này, runner bỏ qua các
  regression cần nó (`rotated-fit`, `slice-sync-frames`, `sr-study-report`) và
  in lý do.

## Tiến độ

**Phase 2 (viewport ownership)**: mọi pane thuộc `ViewportService`:

- `StackViewportService` (`extensions/cornerstone/viewport`, có unit test) là
  implementation của contract `ViewportService` cho mọi pane. Nó enable và
  disable viewport trên engine dùng chung, tải từng display set một vào mỗi pane
  (lần tải mới hủy lần trước, unmount hủy lần đang chạy), xếp thứ tự phần render
  cuối giữa các pane (trước đây là một hàng đợi cấp module), và giữ snapshot của
  mỗi pane: trạng thái (`mounting`, rồi `ready`, `loading` hoặc `error`),
  element đã mount (`mountTarget`), display set, ảnh hiện tại và lý do lỗi
  (`StackViewportError`: `mount`, `empty`, `load`, `render`). Ảnh hiện tại đi
  theo `STACK_NEW_IMAGE`, nên Image Slice Sync và wheel cũng cập nhật snapshot.
  `useSecondaryStackViewport` chỉ còn mount element, gọi `setDisplaySet` khi
  đổi series, đọc snapshot qua `useViewportSnapshot` (`useSyncExternalStore`)
  và đổi lý do lỗi thành câu tiếng Việt. Service thuộc runtime nên dispose cùng
  viewer; vì runtime chỉ có sau lần render đầu, các pane chờ tới lúc đó mới
  mount. Regression `pane-tools` kiểm phím End/Home trên thanh cuộn của pane B
  chuyển pane B tới ảnh cuối rồi ảnh đầu mà pane chính đứng yên.
- Pane chính (`usePrimaryStackViewport`, thay `useRenderingEngine`) cũng mount
  qua service, với ba điểm riêng. Phần render cuối của nó không chờ các pane
  phụ (`renderAlone`). Series mở cho một navigation (measurement, SR, sidebar)
  bắt đầu ngay ở ảnh được yêu cầu (`getInitialImageIndex`), còn cùng series
  nạp lại thì giữ ảnh đang xem (`preservePresentation`, chỉ có unit test: danh
  sách ảnh của một series chỉ được dựng một lần cho mỗi study). Hook chỉ đọc
  phần snapshot không có ảnh hiện tại (`useViewportSnapshotSelector`), và
  chuyển ảnh hiện tại tới `onFrameIndexChange` qua subscription, nên mỗi ảnh
  mới không render lại cả viewer (khi chạy cine, handler bỏ qua). Viewport
  được publish (`viewportInstance`, `viewportEl`) khi pane đã hiện series đầu
  tiên và giữ qua các lần đổi series; `attachedStack` theo mỗi stack đã đặt
  (`isStackAttached`: `ready`, hoặc chỉ lần render đầu chưa xong).
  `viewport.setImageIndex` không còn đường chuyển ảnh trực tiếp khi có
  service; một pane mà lần render đầu chưa xong vẫn chuyển ảnh được.
- Service là owner duy nhất của `StackViewport.setStack`. Đường attach dự phòng
  (`attachDisplaySet`, `ensureStackOnViewport`, watchdog, wrapper
  `setImageId`), guard "cooldown sau thao tác người dùng" và `useForceZoomOne`
  đã bị xóa. Pane chính publish `attachedStack` khi stack đã đặt;
  `useSelectedSeriesLoading` (`basic-viewer/application`) chạy theo tín hiệu đó
  (trước đây poll 50 ms), chỉ còn áp dụng navigation mà pane chưa áp dụng
  được, và giữ trạng thái loading của series đang chọn.
- Thứ tự ảnh của một series là thứ tự `files` của nó, tức thứ tự instance từ
  data source (`generate-dicom-manifest` sắp theo InstanceNumber). Engine,
  `useSelectedSeriesLoading`, measurement, SR export và Image Slice Sync đều
  đánh index theo danh sách này. `createDisplaySetFromSeries` chỉ còn dùng cho
  display set của runtime (`stackSopClassHandler`).
- Service enable/disable viewport qua
  `mountStackViewport`/`unmountStackViewport`
  (`lib/viewer/stackViewportLifecycle`); helper chỉ disable viewport còn nằm
  trên element của chính nó. Hook của pane chính và pane phụ có cùng hình
  dạng: một effect mount element vào service trong suốt thời gian element
  mount, một effect gọi `setDisplaySet` khi đổi series. Teardown chạy
  ngay khi unmount; teardown trễ 120 ms trước đây tắt nhầm viewport của viewer
  mới khi đổi study (regression `study-switch`). Bước chờ element, chờ kích
  thước và xóa canvas Cornerstone toàn trang đã bị xóa.
- Readiness lấy từ event thật của Cornerstone 3D (`STACK_NEW_IMAGE`,
  `IMAGE_RENDERED`) qua `useImageReadiness`: ảnh đang hiển thị
  (`getCornerstoneImage()`) có thuộc series đã chọn hay không. Polling/retry
  (`useEnsureImageRendered`, `lib/viewer/polling`) đã bị xóa. Hook không dựa vào
  `viewportStatus`, vì nó về `PRE_RENDER` mỗi lần cuộn hoặc đổi VOI, còn
  `setStack` đổi current image ID trước khi ảnh mới được load.
- Engine chỉ resize khi một canvas lệch kích thước với element của nó
  (`resizeEngineIfNeeded`), vì `engine.resize()` xóa canvas của mọi pane. Fit
  tự động giữ rotation/flip (`fitViewportKeepingOrientation`); chỉ Reset View
  đưa orientation về mặc định. `resetCamera` fit ảnh chưa xoay và xoay giữ
  nguyên zoom, nên ảnh không vuông xoay 90° từng tràn ô (hoặc nhỏ hơn ô). Fit
  giờ đo phần canvas mà các góc ảnh chiếm trước và sau khi xoay
  (`lib/viewer/imageFill`, có unit test) rồi chỉnh `parallelScale` để ảnh xoay
  chiếm ô như ảnh chưa xoay. Rotate trên một view chưa bị người dùng pan/zoom
  cũng fit lại theo cách đó; view đã pan/zoom thì giữ nguyên zoom. Regression
  `rotated-fit` kiểm cả hai trên series 512×256 của study tổng hợp. Phần hình
  học giữ khung hình khi resize (`lib/viewer/resizeGeometry`) là hàm thuần và
  có unit test.
- Cả hai pane hiện stack qua cùng một đường: `createCancellingQueue`
  (`lib/utils/asyncQueues`) chạy từng lần tải một và hủy các lần trước khi có
  lần mới, còn `showPaneStack` (`lib/viewer/paneStack`) gọi `attachStack`
  (`lib/viewer/stackAttach`: giữ stack đang hiện, resize engine khi cần trước
  `setStack`, reset camera, thử lại tối đa hai lần, dừng khi bị hủy) rồi render
  tới khi Cornerstone báo đã vẽ. Pane chính vì vậy không còn gọi `setStack`
  chồng lên lần tải trước. Cả ba phần đều có unit test.
- Sau `setStack`, mọi pane (chính và phụ) render qua cùng một helper
  `renderViewportUntilReady` (`lib/viewer/renderUntilReady`): render, chờ
  `IMAGE_RENDERED`, retry với độ trễ tăng dần. Vòng poll 120 ms của pane chính
  đã bị xóa.
- Reset View phát `VIEW_RESET_EVENT` trên element của pane
  (`lib/viewer/viewportActions`). Window/Level đã lưu của pane chính
  (`useStackVoiPersistence`) và trạng thái Invert của mọi pane nghe event này,
  thay vì toolbar tự xóa chúng cho từng loại pane. Cornerstone không có event
  cho invert, nên Invert phát `VIEW_INVERT_EVENT`; `useViewportInvert` đọc lại
  viewport khi có event này, khi reset, và khi viewport hiện stack mới.
  Regression `toolbar-actions` kiểm mục Invert theo pane đang active, bỏ chọn
  sau reset ở cả hai pane, và Window/Level đã kéo không quay lại sau Reset View
  rồi cuộn ảnh.
- Split layout dùng `ViewportGrid`; lifecycle của mỗi pane phụ thuộc
  `StackViewportService` của runtime. Image Slice Sync dùng vị trí ảnh từ
  manifest cho series chưa load (`lib/cornerstone/imageSliceSync`). Hai pane
  khác frame of reference giữ khoảng cách giữa hai lát đang hiện lúc bật sync,
  hoặc lúc một pane đổi stack (`crossFrameRegistry`, có unit test); tắt hay
  bật lại sync thì ghép lại từ đầu. `calculateViewportsSpatialRegistration`
  của Cornerstone 3.33 tra `imagePlaneModule` theo index lát thay vì image ID
  nên không bao giờ đăng ký được, và trước đây pane kia đứng yên. Regression
  `slice-sync-frames` kiểm việc này trên hai series khác frame of reference
  của study tổng hợp.

**Phase 3–4** đã bắt đầu: `basic-viewer/application` có thêm các phần thuần
hoặc độc lập với Cornerstone, tách ra từ `BasicViewerImplementation.tsx`:
`measurementSnapshot` (merge snapshot measurement, tìm series của ảnh),
`useSrCreateDialog` (hộp thoại tạo SR), `useHiddenMeasurements` (ẩn/hiện
measurement), `useViewerToolMode` (tool đang chọn, kích hoạt trong tool group
và khóa tool chỉnh sửa khi đang mở SR), `useMeasurementSelection` (measurement
đang chọn; bỏ chọn khi measurement không còn hiển thị, theo hàm thuần
`isMeasurementSelectionShown`), `useMeasurementSelectionStyles` (đồng bộ style
và selection gốc của Cornerstone; phải gọi sau `useMeasurementBridge`, vì
selection gốc chỉ theo annotation đang hiện) và `useMeasurementRemoval` (luồng
xóa, logic nằm trong hàm thuần `removeMeasurement`). Thêm vào đó là
`useStudyMeta` (metadata của study), `useMeasurementList` (danh sách measurement
của study: nằm trong measurement service của runtime, đọc qua `MeasurementList`
bằng `useSyncExternalStore`; snapshot của `useMeasurements` không đổi gì thì
không ghi gì, nên không render lại),
`useStructuredReports` (các SR tạo trong phiên hoặc có sẵn trong study và SR
đang mở),
`useCinePlayback` và `useViewportFrameNavigation` (trạng thái phát và fps của
cine, frame theo viewport và handler đổi frame), `useViewerCine` (cine của pane
chính: panel, việc chuẩn bị stack của `useCine`, khóa tương tác và các command
cine), `useWorkspaceSeries` (series của pane đang active và các
series đang hiện), `useSeriesNavigation` (điều hướng đang chờ: series và ảnh
mà pane chính sẽ mở series ở đó; chọn series mặc định; chọn series từ sidebar)
và `useViewportRenderRequest` (yêu cầu một pane render; bỏ qua sau khi viewer
unmount). Hook này tìm engine của pane qua `renderViewportById` rồi gọi hàm thuần
`renderViewportIfAlive` (`lib/viewer/safeRender`, có unit test), bỏ qua engine
đã bị hủy theo `hasBeenDestroyed` của Cornerstone. Danh sách của panel là hàm
thuần `listPanelMeasurements` (có unit test). Hàng đợi nhảy tới measurement và
việc gộp các lần xóa trùng dùng helper thuần `lib/utils/asyncQueues`. Chờ
annotation xuất hiện trong state của Cornerstone (`ensureAnnotationAvailable`)
dùng event `ANNOTATION_ADDED` thay vì poll; đường chờ này có unit test, vì với
dữ liệu mẫu annotation luôn có sẵn khi điều hướng.

Nhảy tới measurement là command `measurement.jumpTo` với input
`{ annotationUID }`; measurement tự ghi pane và ảnh của nó. Card của panel gọi
command này; `useMeasurementNavigation` của mode đăng ký nó và cho các lần nhảy
chạy lần lượt, chỉ giữ lần chờ mới nhất. Mở SR cũng đi qua hàng đợi đó, nên
auto-select của `useMeasurementBridge` cũng nhường cho lần nhảy của SR. Mở hay
đóng SR dừng lần nhảy đang chạy ở bước kế tiếp và bỏ lần đang chờ: trước đây
lần chờ vẫn chạy sau khi đóng và mở lại SR của nó (regression `sr-study-report`
đổi SR rồi đóng trong cùng một task để giữ lỗi này không quay lại). Phần
điều hướng là hàm thuần `navigateToMeasurement` (`lib/viewer/measurementNavigation`,
có unit test với viewport và annotation giả). Hàm này thử lần lượt ba đường
(pane đã vẽ measurement, pane chính khi đang hiện series đó, series khác) và tìm
viewport qua `findStackViewport` thay vì `renderingEngineRef`. Phần Cornerstone
(annotation state, gắn và chọn annotation, hủy thao tác vẽ) đến từ
`cornerstoneMeasurementAnnotations` của Cornerstone extension. Ảnh của
measurement tính bằng hàm thuần `resolveMeasurementImageIndex` (`lib/viewer`,
có unit test). Đổi ảnh vẫn dùng `setImageIdIndex` của Cornerstone, không qua
`viewport.setImageIndex`. Command đó dùng `jumpToSlice` với `debounceLoading`:
với ảnh chưa có trong cache, index hiện tại chỉ đổi sau 40 ms, còn đường pane
chính cần index mới ngay khi await xong. Snapshot của service vẫn theo kịp qua
`STACK_NEW_IMAGE`. Chọn tool cũng là command (`tool.activate`, do
`useViewerToolMode` đăng ký), nên toolbar không còn nhận callback chọn tool.

Measurement của series không có ảnh thì không điều hướng: panel chỉ liệt kê
measurement của series đang hiện hoặc của SR tạo trên series đó. Hai đường cũ
"series chưa có file" và "ảnh đã hiện" đã bị xóa: gắn probe vào mọi đường, 14
regression không lần nào đi hết hai đường này, và đọc code cũng thấy không
click nào tới được chúng. Mỗi đường còn lại có regression:
`measurement-navigation` phủ pane đã vẽ và pane chính (chỉ đổi ảnh, không
`setStack`, không hiện ảnh trung gian, kể cả khi ảnh đã hiện sẵn);
`sr-cross-series` phủ series khác (mở SR của series A khi pane đang ở series B
phải chỉ gọi một `setStack`, bắt đầu ngay ở ảnh đã đo). Chỉ đường series khác
đặt điều hướng đang chờ; đường pane chính xóa nó khi đã tới ảnh đo.

Còn lại:

- Viewport service mới sở hữu mount, stack và ảnh hiện tại. Readiness
  (`useImageReadiness`), resize và fit (`useViewportGridResize`,
  `useViewportAutoFitOnResize`), preload và Window/Level đã lưu vẫn là hook
  riêng đọc viewport của pane. Không hook nào còn giữ `renderingEngineRef`:
  auto-fit lấy engine từ viewport (`getRenderingEngine`), còn render và điều
  hướng tìm pane theo id.
- Phase 1: runtime đã được dùng cho toolbar (chọn tool, các thao tác xem
  Rotate, Flip, Invert, Reset View và cine), cho thanh cuộn của mọi pane
  (`viewport.setImageIndex`), cho việc nhảy tới measurement và cho lifecycle
  của mọi pane (viewport service). Trạng thái cine không còn chia đôi giữa
  workspace và mode: `useViewerCine` của mode giữ panel, việc chuẩn bị và khóa
  tương tác, và đăng ký `cine.toggle` (mở hoặc đóng, luôn ở trạng thái dừng),
  `cine.setPlaying` (chỉ phát khi panel mở trên stack đã chuẩn bị xong, như nút
  Play) và `cine.setFrameRate`. Workspace chỉ nhận `CineViewState` để hiển thị.
  Regression `cine` kiểm Play/Pause, hạ tốc độ xuống 1 FPS (tốc độ phải tới
  Cornerstone, không chỉ đổi số trên control), Escape đóng cine, và mở SR khi
  cine đang phát thì cine đóng và pane đứng ở ảnh của measurement; trước đó
  chỉ `invert` mở cine. `viewport.capture` đã bị bỏ khỏi schema: hộp thoại
  Capture đọc element của pane để lấy kích thước và ảnh xem trước, và chưa nơi
  nào khác cần chụp ảnh; khi có (phím tắt, xuất báo cáo) thì thêm lại command.
  Measurement service của runtime giữ danh sách measurement của study: panel
  đọc qua `MeasurementList` (runtime đăng ký nó sau service, nên nó được dispose
  trước và bỏ qua mọi lần ghi đến muộn), còn `measurement.jumpTo` và việc mở SR
  tìm measurement bằng `get`/`getAll` của service. Snapshot từ Cornerstone vẫn
  đi qua `useMeasurements` rồi `mergeMeasurementSnapshot`; chưa có adapter
  annotation ghi thẳng vào service. Display set service (các pane tự dựng
  display set từ series) vẫn chưa có consumer.
- Phase 3–4: `BasicViewerImplementation.tsx` (455 dòng) chủ yếu còn là phần nối
  các hook. Nếu đường pane chính bỏ qua ảnh đã hiện, đường
  series khác vẫn chọn được measurement nhưng để lại điều hướng đang chờ cho
  series đang hiện; regression không bắt được, nhưng lần điều hướng sau (sidebar
  hay measurement) luôn ghi đè nó, nên chỉ lộ ra nếu engine gắn lại đúng stack
  đó.
- `invert` từng fail một lần trên 16 lần chạy SwiftShader: menu Invert vẫn tắt
  30 s trong khi ảnh đã render. Diagnostic khi timeout giờ ghi ảnh đang hiển
  thị và ảnh hiện tại; chưa tái hiện được.

## Các phase tiếp theo

1. **Runtime adoption:** tạo một `ViewerRuntime` cho mỗi `BasicViewer`, register static
   data source, stack SOP handler và typed commands; legacy Viewer vẫn render UI.
2. **Viewport ownership:** triển khai `ViewportService` trong Cornerstone extension và
   gom engine creation, enable/disable, attach stack, readiness, resize, preload và
   cleanup vào một lifecycle owner.
3. **Viewer controller:** chuyển orchestration khỏi `Viewer.tsx` sang
   `basic-viewer/application`; Viewer component chỉ còn composition và view model.
4. **Measurement ownership:** Cornerstone annotation adapter đồng bộ với một
   `MeasurementService`; panel và navigation không đọc vendor global state.
5. **SR boundary:** DICOM SR service dùng canonical Study/Measurement/DisplaySet, tách
   serializer khỏi React hook và Cornerstone state.
6. **UI extension cleanup:** toolbar gọi typed commands; layout/panels nhận view model;
   xóa prop drilling và deep legacy imports.
7. **Facade removal:** xóa `lib/pacs`, legacy Cornerstone hook re-exports và legacy
   Viewer wrapper khi không còn consumer.
8. **Mở rộng khi có nhu cầu:** viewport grid đã có cho split layout; chỉ thêm
   hanging-protocol engine khi có comparison, fusion hoặc MPR. Không sao chép
   toàn bộ OHIF service graph sớm.
