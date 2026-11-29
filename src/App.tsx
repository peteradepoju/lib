import { Suspense, lazy } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { Shell } from "./components/shell";
import { ConfirmProvider, Spinner, Toaster } from "./components/ui";
import { Offline, UpdateReady } from "./components/install";
import { Catalogue } from "./pages/catalogue";
import { ReadingRoom } from "./pages/reading-room";
import { Read } from "./pages/read";

// The Catalogue, the Reading Room and the reader itself are what lib is opened for, so they come
// with it. The other rooms are fetched the first time you walk into them, which keeps the first
// load small — it matters most on a phone, which is where a library is most often opened.
const Lima = lazy(() => import("./pages/lima").then(m => ({ default: m.Lima })));
const LectureRoom = lazy(() => import("./pages/lecture").then(m => ({ default: m.LectureRoom })));
const PrintRoom = lazy(() => import("./pages/print").then(m => ({ default: m.PrintRoom })));
const Scanning = lazy(() => import("./pages/scanning").then(m => ({ default: m.Scanning })));
const Reserve = lazy(() => import("./pages/reserve").then(m => ({ default: m.Reserve })));
const Office = lazy(() => import("./pages/office").then(m => ({ default: m.Office })));
const Workshop = lazy(() => import("./pages/workshop").then(m => ({ default: m.Workshop })));
const Study = lazy(() => import("./pages/study").then(m => ({ default: m.Study })));

function Opening() {
  return <div className="grid place-items-center py-24"><Spinner /></div>;
}

export default function App() {
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, "")}>
      <ConfirmProvider>
        <Shell>
          <Suspense fallback={<Opening />}>
            <Routes>
              <Route path="/" element={<Navigate to="/catalogue" replace />} />
              <Route path="/catalogue" element={<Catalogue />} />
              <Route path="/reading" element={<ReadingRoom />} />
              <Route path="/read/:id" element={<Read />} />
              <Route path="/lecture" element={<LectureRoom />} />
              <Route path="/print" element={<PrintRoom />} />
              <Route path="/scanning" element={<Scanning />} />
              <Route path="/workshop" element={<Workshop />} />
              <Route path="/study" element={<Study />} />
              <Route path="/reserve" element={<Reserve />} />
              <Route path="/office" element={<Office />} />
              <Route path="/lima" element={<Lima />} />
              <Route path="*" element={<Navigate to="/catalogue" replace />} />
            </Routes>
          </Suspense>
        </Shell>
        <Toaster />
        <UpdateReady />
        <Offline />
      </ConfirmProvider>
    </BrowserRouter>
  );
}
