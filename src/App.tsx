import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { Shell } from "./components/shell";
import { ConfirmProvider, Toaster } from "./components/ui";
import { Office, PrintRoom, Reserve, Scanning, Study, Workshop } from "./pages/rooms";
import { Catalogue } from "./pages/catalogue";
import { ReadingRoom } from "./pages/reading-room";
import { Read } from "./pages/read";
import { Lima } from "./pages/lima";
import { LectureRoom } from "./pages/lecture";

export default function App() {
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, "")}>
      <ConfirmProvider>
        <Shell>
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
        </Shell>
        <Toaster />
      </ConfirmProvider>
    </BrowserRouter>
  );
}
