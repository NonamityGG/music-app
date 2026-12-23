// Резонанс для ПК — the mouse pointers in Резонанс's colours. Windows' own pointers
// (the ones that were there before: the arrow, link hand, text, busy, working
// in the background, the resize and move arrows, crosshair, "unavailable",
// help, pen, alternate select, location, person) keep their shapes and are
// recoloured pixel by pixel in the chosen palette: the light body turns deep
// plum, the dark outline turns into a neon edge running through the palette's
// colours, the soft shadow into a glow, and coloured parts (the busy ring) take
// the palette too. Every size inside a file and every frame of an animation is
// recoloured, so they stay as sharp and as smooth as Windows' own.
//
// They go into a scheme of Windows' own (Control Panel\Cursors); the pointers
// that were there are saved first and put back by Restore.

using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.Drawing.Drawing2D;
using System.IO;
using System.Runtime.InteropServices;
using Microsoft.Win32;

namespace Rezonans
{
    internal static class Cursors
    {
        private const string RegCursors = @"Control Panel\Cursors";
        private const string Backup = @"Software\Rezonans\CursorsBackup";
        private const string SchemeName = "Резонанс";
        private const string None = "\u0001none";

        // the registry names, in the order Windows lists a scheme, and the file each
        // one has in Windows' own scheme (text and crosshair are built in there:
        // their look-alikes from the Cursors folder stand in)
        private static readonly string[][] Stock =
        {
            new[] { "Arrow", "aero_arrow.cur" }, new[] { "Help", "aero_helpsel.cur" }, new[] { "AppStarting", "aero_working.ani" },
            new[] { "Wait", "aero_busy.ani" }, new[] { "Crosshair", "cross_r.cur" }, new[] { "IBeam", "beam_r.cur" },
            new[] { "NWPen", "aero_pen.cur" }, new[] { "No", "aero_unavail.cur" }, new[] { "SizeNS", "aero_ns.cur" },
            new[] { "SizeWE", "aero_ew.cur" }, new[] { "SizeNWSE", "aero_nwse.cur" }, new[] { "SizeNESW", "aero_nesw.cur" },
            new[] { "SizeAll", "aero_move.cur" }, new[] { "UpArrow", "aero_up.cur" }, new[] { "Hand", "aero_link.cur" },
            new[] { "Pin", "aero_pin.cur" }, new[] { "Person", "aero_person.cur" },
        };

        private static readonly object CursorLock = new object();
        private static Color _c1, _c2, _c3;

        // ---------- on and off ----------

        internal static void Apply(string c1, string c2, string c3, string style = "original")
        {
            lock (CursorLock) ApplyCore(c1, c2, c3, style == "authentic");
        }

        private static void ApplyCore(string c1, string c2, string c3, bool authentic)
        {
            try
            {
                SetColors(c1, c2, c3);
                SaveBackup();
                var dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Rezonans", "cursors", Key(authentic));
                Directory.CreateDirectory(dir);
                var files = Write(dir, authentic);
                using (var reg = Registry.CurrentUser.CreateSubKey(RegCursors))
                {
                    foreach (var kv in files) reg.SetValue(kv.Key, kv.Value, RegistryValueKind.ExpandString);
                    reg.SetValue("", SchemeName);
                    reg.SetValue("Scheme Source", 1, RegistryValueKind.DWord);
                }
                using (var schemes = Registry.CurrentUser.CreateSubKey(RegCursors + @"\Schemes"))
                {
                    var list = new List<string>();
                    foreach (var s in Stock) list.Add(files.TryGetValue(s[0], out var f) ? f : "");
                    schemes.SetValue(SchemeName, string.Join(",", list), RegistryValueKind.ExpandString);
                }
                Reload();
                CleanOld(dir);
                Program.Log("курсоры Резонанса: " + files.Count + " шт., " + c1 + " " + c2 + " " + c3 + (authentic ? " (Authentic)" : " (Original)"));
            }
            catch (Exception e) { Program.Log("курсоры: " + e.Message); }
        }

        internal static void Restore()
        {
            lock (CursorLock) RestoreCore();
        }

        private static void RestoreCore()
        {
            try
            {
                using (var bk = Registry.CurrentUser.OpenSubKey(Backup))
                {
                    if (bk == null) return;
                    using (var reg = Registry.CurrentUser.CreateSubKey(RegCursors))
                    {
                        foreach (var s in Stock)
                        {
                            var v = bk.GetValue(s[0]) as string;
                            if (v == null || v == None) reg.DeleteValue(s[0], false);
                            else reg.SetValue(s[0], v, SavedStringKind(bk, s[0], RegistryValueKind.ExpandString));
                        }
                        var scheme = bk.GetValue("_scheme") as string;
                        if (scheme == null || scheme == None) reg.DeleteValue("", false);
                        else reg.SetValue("", scheme, SavedStringKind(bk, "_scheme", RegistryValueKind.String));
                        var src = bk.GetValue("_source");
                        if (src is int n) reg.SetValue("Scheme Source", n, RegistryValueKind.DWord);
                        else reg.DeleteValue("Scheme Source", false);
                    }
                }
                Registry.CurrentUser.DeleteSubKeyTree(Backup, false);
                using (var schemes = Registry.CurrentUser.OpenSubKey(RegCursors + @"\Schemes", true)) schemes?.DeleteValue(SchemeName, false);
                Reload();
                Program.Log("курсоры: как было");
            }
            catch (Exception e) { Program.Log("курсоры (вернуть): " + e.Message); }
        }

        // the pointers that were there before Резонанс: saved once, so they can come back
        private static void SaveBackup()
        {
            using (var existing = Registry.CurrentUser.OpenSubKey(Backup)) if (existing != null) return;
            using (var reg = Registry.CurrentUser.OpenSubKey(RegCursors))
            using (var bk = Registry.CurrentUser.CreateSubKey(Backup))
            {
                foreach (var s in Stock) SaveString(reg, bk, s[0], s[0]);
                SaveString(reg, bk, "", "_scheme");
                var src = reg?.GetValue("Scheme Source");
                if (src is int n) bk.SetValue("_source", n, RegistryValueKind.DWord);
            }
        }

        private static void SaveString(RegistryKey from, RegistryKey to, string name, string saved)
        {
            var value = from?.GetValue(name, null, RegistryValueOptions.DoNotExpandEnvironmentNames) as string;
            to.SetValue(saved, value ?? None, RegistryValueKind.String);
            if (value != null) to.SetValue("_kind." + saved, (int)from.GetValueKind(name), RegistryValueKind.DWord);
        }

        private static RegistryValueKind SavedStringKind(RegistryKey key, string name, RegistryValueKind fallback)
        {
            var kind = key.GetValue("_kind." + name);
            if (kind is int n && (n == (int)RegistryValueKind.String || n == (int)RegistryValueKind.ExpandString))
                return (RegistryValueKind)n;
            return fallback;
        }

        private static void Reload()
        {
            SystemParametersInfo(0x0057 /* SPI_SETCURSORS */, 0, IntPtr.Zero, 0x01 | 0x02);
        }

        private static void CleanOld(string keep)
        {
            try
            {
                foreach (var d in Directory.GetDirectories(Path.GetDirectoryName(keep)))
                    if (!string.Equals(d, keep, StringComparison.OrdinalIgnoreCase))
                        try { Directory.Delete(d, true); } catch { /* still in use: next time */ }
            }
            catch { }
        }

        private static string Key(bool authentic)
        {
            Func<Color, string> h = c => c.R.ToString("x2") + c.G.ToString("x2") + c.B.ToString("x2");
            return "v3-" + (authentic ? "authentic-" : "original-") + h(_c1) + "-" + h(_c2) + "-" + h(_c3);
        }

        private static void SetColors(string c1, string c2, string c3)
        {
            _c1 = Parse(c1, Color.FromArgb(0x7c, 0x4d, 0xff));
            _c2 = Parse(c2, Color.FromArgb(0xc3, 0xa6, 0xff));
            _c3 = Parse(c3, Color.FromArgb(0xff, 0x6f, 0xd8));
        }

        private static Color Parse(string hex, Color fallback)
        {
            try
            {
                var h = (hex ?? "").Trim().TrimStart('#');
                if (h.Length != 6) return fallback;
                return Color.FromArgb(Convert.ToInt32(h.Substring(0, 2), 16), Convert.ToInt32(h.Substring(2, 2), 16), Convert.ToInt32(h.Substring(4, 2), 16));
            }
            catch { return fallback; }
        }

        // ---------- the files ----------

        // the pointer a name had before Резонанс (or Windows' own), as a file
        private static string Source(string name, string stock)
        {
            string was = null;
            try
            {
                using (var bk = Registry.CurrentUser.OpenSubKey(Backup)) was = bk?.GetValue(name) as string;
            }
            catch { }
            if (!string.IsNullOrEmpty(was) && was != None)
            {
                var p = Environment.ExpandEnvironmentVariables(was);
                if (File.Exists(p) && (p.EndsWith(".cur", StringComparison.OrdinalIgnoreCase) || p.EndsWith(".ani", StringComparison.OrdinalIgnoreCase))) return p;
            }
            var own = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "Cursors", stock);
            return File.Exists(own) ? own : null;
        }

        private static Dictionary<string, string> Write(string dir, bool authentic)
        {
            var map = new Dictionary<string, string>();
            foreach (var s in Stock)
            {
                var src = Source(s[0], s[1]);
                if (src == null) continue;
                try
                {
                    var bytes = File.ReadAllBytes(src);
                    if (src.EndsWith(".cur", StringComparison.OrdinalIgnoreCase) && (s[0] == "Arrow" || s[0] == "Hand"))
                        DrawFamily(bytes, s[0] == "Hand", authentic);
                    else if (!authentic)
                    {
                        if (src.EndsWith(".ani", StringComparison.OrdinalIgnoreCase)) RecolorAni(bytes);
                        else RecolorCur(bytes, 0, bytes.Length);
                    }
                    var path = Path.Combine(dir, s[0].ToLowerInvariant() + Path.GetExtension(src).ToLowerInvariant());
                    File.WriteAllBytes(path, bytes);
                    map[s[0]] = path;
                }
                catch (Exception e) { Program.Log("курсор " + s[0] + ": " + e.Message); }
            }
            return map;
        }

        // Both families have original arrow and hand artwork. Draw on every
        // normal 32-bit CUR image; keep its
        // dimensions, hotspot, AND mask layout, and any unknown formats intact.
        private static void DrawFamily(byte[] b, bool hand, bool authentic)
        {
            if (b.Length < 6 || BitConverter.ToUInt16(b, 2) != 2) return;
            int count = BitConverter.ToUInt16(b, 4);
            for (int n = 0; n < count; n++)
            {
                int entry = 6 + n * 16;
                if (entry + 16 > b.Length) return;
                int off = BitConverter.ToInt32(b, entry + 12), size = BitConverter.ToInt32(b, entry + 8);
                if (off < 0 || size < 40 || (long)off + size > b.Length) continue;
                if (BitConverter.ToInt32(b, off) != 40 || BitConverter.ToUInt16(b, off + 14) != 32 || BitConverter.ToInt32(b, off + 16) != 0) continue;
                int w = BitConverter.ToInt32(b, off + 4), h = BitConverter.ToInt32(b, off + 8) / 2;
                if (w < 16 || w > 256 || h < 16 || h > 256) continue;
                int stride = ((w + 31) / 32) * 4, px = off + 40, mask = px + w * h * 4;
                if (mask + stride * h > off + size) continue;
                float hx = BitConverter.ToUInt16(b, entry + 4) + .5f, hy = BitConverter.ToUInt16(b, entry + 6) + .5f;
                if (hx >= w || hy >= h) continue;
                // Scale the design by the image dimensions, then fit around the
                // exact hotspot rather than shifting where a click will land.
                float scale = Math.Min(w, h) / 32f;
                scale = Math.Min(scale, Math.Min((w - hx - .1f) / (hand ? 14 : 19), (h - hy - .1f) / (hand ? 25 : 26)));
                if (hand) scale = Math.Min(scale, hx / 8);
                if (scale < .3f) continue;
                using (var bitmap = new Bitmap(w, h, PixelFormat.Format32bppArgb))
                using (var g = Graphics.FromImage(bitmap))
                using (var path = new GraphicsPath())
                {
                    if (!authentic)
                    {
                        // Original keeps crisp, chamfered edges and a narrow, cut arrow stem.
                        path.AddPolygon(hand ? new[] {
                            new PointF(0, 0), new PointF(2.5f, 1.4f), new PointF(2.5f, 7),
                            new PointF(4.5f, 5.8f), new PointF(6.7f, 6.7f),
                            new PointF(6.7f, 8.5f), new PointF(8.7f, 7.5f),
                            new PointF(10.4f, 8.7f), new PointF(10.4f, 10.1f),
                            new PointF(12.1f, 9.6f), new PointF(13.4f, 11),
                            new PointF(13.4f, 15.5f), new PointF(10.8f, 20.6f),
                            new PointF(10.8f, 24), new PointF(-.5f, 24),
                            new PointF(-.5f, 21), new PointF(-7.3f, 14),
                            new PointF(-7.3f, 11.6f), new PointF(-4.9f, 10.9f),
                            new PointF(-2.2f, 13), new PointF(-2.2f, 1.6f),
                        } : new[] {
                            new PointF(0, 0), new PointF(18.5f, 13.1f), new PointF(10.9f, 14.6f),
                            new PointF(14.1f, 22.8f), new PointF(13.4f, 24.7f), new PointF(10.9f, 25.5f),
                            new PointF(7.1f, 16.9f), new PointF(2, 22),
                        });
                    }
                    else if (hand)
                    {
                        path.StartFigure();
                        path.AddBezier(0, 0, -2, 0, -3, 1, -3, 3);
                        path.AddLine(-3, 3, -3, 12);
                        path.AddBezier(-3, 12, -9, 8, -9, 14, -5, 17);
                        path.AddBezier(-5, 17, -3, 20, -1, 21, -1, 24);
                        path.AddLine(-1, 24, 10, 24);
                        path.AddBezier(10, 24, 10, 21, 13, 17, 13, 13);
                        path.AddLine(13, 13, 13, 11);
                        path.AddBezier(13, 11, 13, 8, 10, 7, 9, 9);
                        path.AddBezier(9, 9, 9, 6, 6, 6, 5, 8);
                        path.AddBezier(5, 8, 5, 5, 3, 5, 2, 7);
                        path.AddLine(2, 7, 2, 3);
                        path.AddBezier(2, 3, 2, 1, 1, 0, 0, 0);
                        path.CloseFigure();
                    }
                    else
                    {
                        path.AddPolygon(new[] {
                            new PointF(0, 0), new PointF(17.5f, 15.8f), new PointF(10.3f, 16.4f),
                            new PointF(13.9f, 23.9f), new PointF(10.4f, 25.5f), new PointF(6.7f, 18),
                            new PointF(1.7f, 23),
                        });
                    }

                    g.SmoothingMode = SmoothingMode.AntiAlias;
                    g.CompositingQuality = CompositingQuality.HighQuality;
                    g.TranslateTransform(hx, hy);
                    g.ScaleTransform(scale, scale);
                    using (var dark = new Pen(Color.FromArgb(245, 11, 6, 23), 2.8f) { LineJoin = LineJoin.Round })
                    using (var light = new Pen(authentic ? Color.FromArgb(234, 224, 255) : Mix(_c2, Color.White, .68f), 1.15f) { LineJoin = LineJoin.Round })
                    using (var seam = new Pen(Color.FromArgb(158, 111, 212), .9f) { StartCap = LineCap.Round, EndCap = LineCap.Round })
                    using (var body = new LinearGradientBrush(new PointF(0, 0), new PointF(12, 24),
                        authentic ? Color.FromArgb(93, 56, 144) : Mix(_c1, Color.White, .15f),
                        authentic ? Color.FromArgb(35, 18, 60) : Mix(_c3, Color.FromArgb(30, 18, 48), .66f)))
                    {
                        g.DrawPath(dark, path);
                        g.FillPath(body, path);
                        if (!authentic)
                        {
                            using (var facet = new SolidBrush(Color.FromArgb(123, _c2)))
                                g.FillPolygon(facet, hand ? new[] {
                                    new PointF(0, 3), new PointF(1.4f, 4), new PointF(1.4f, 15),
                                    new PointF(7, 18.5f), new PointF(.7f, 18.5f), new PointF(0, 15.4f),
                                } : new[] {
                                    new PointF(2, 3.2f), new PointF(15, 12.5f), new PointF(8.7f, 13.4f),
                                    new PointF(4.1f, 16.1f),
                                });
                        }
                        g.DrawPath(light, path);
                        if (authentic && hand)
                        {
                            g.DrawLine(seam, -.1f, 18.5f, 7.8f, 18.5f);
                        }
                        else if (authentic)
                        {
                            g.DrawLine(seam, 2.9f, 5.3f, 11.6f, 13.3f);
                        }
                    }

                    Array.Clear(b, mask, stride * h);
                    for (int row = 0; row < h; row++)
                        for (int x = 0; x < w; x++)
                        {
                            var c = bitmap.GetPixel(x, h - 1 - row);
                            int p = px + (row * w + x) * 4;
                            b[p] = c.B;
                            b[p + 1] = c.G;
                            b[p + 2] = c.R;
                            b[p + 3] = c.A;
                            if (c.A == 0) b[mask + row * stride + x / 8] |= (byte)(0x80 >> (x % 8));
                        }
                }
            }
        }

        // an .ani is RIFF "ACON": every "icon" chunk inside is a whole .cur
        private static void RecolorAni(byte[] b)
        {
            if (b.Length < 12 || b[0] != 'R' || b[1] != 'I' || b[2] != 'F' || b[3] != 'F') return;
            Chunks(b, 12, b.Length);
        }

        private static void Chunks(byte[] b, int at, int end)
        {
            while (at + 8 <= end)
            {
                string id = "" + (char)b[at] + (char)b[at + 1] + (char)b[at + 2] + (char)b[at + 3];
                int size = BitConverter.ToInt32(b, at + 4);
                int data = at + 8;
                if (size < 0 || data + size > end) return;
                if (id == "LIST") Chunks(b, data + 4, data + size);
                else if (id == "icon") RecolorCur(b, data, size);
                at = data + size + (size & 1);
            }
        }

        // a .cur/.ico: every 32-bit image in it is recoloured where it lies
        private static void RecolorCur(byte[] b, int at, int len)
        {
            if (len < 6) return;
            int count = BitConverter.ToUInt16(b, at + 4);
            for (int i = 0; i < count; i++)
            {
                int e = at + 6 + 16 * i;
                if (e + 16 > at + len) return;
                int size = BitConverter.ToInt32(b, e + 8);
                int off = at + BitConverter.ToInt32(b, e + 12);
                if (off + 40 > at + len || off + size > at + len) continue;
                if (b[off] == 0x89) continue; // a PNG image: left as it is (Windows' own have none)
                int w = BitConverter.ToInt32(b, off + 4);
                int h = BitConverter.ToInt32(b, off + 8) / 2;
                int bpp = BitConverter.ToUInt16(b, off + 14);
                int head = BitConverter.ToInt32(b, off);
                if (bpp != 32 || w <= 0 || h <= 0 || off + head + w * h * 4 > at + len) continue;
                Recolor(b, off + head, w, h);
            }
        }

        // the colour work, on bottom-up BGRA rows
        private static void Recolor(byte[] b, int px, int w, int h)
        {
            // where the pointer itself is (before the glow is added around it)
            var solid = new byte[w * h];
            for (int k = 0; k < w * h; k++) solid[k] = b[px + k * 4 + 3];
            var body = Color.FromArgb(34, 22, 62);
            for (int row = 0; row < h; row++)
            {
                int y = h - 1 - row; // the picture's own row, top down
                for (int x = 0; x < w; x++)
                {
                    int i = px + (row * w + x) * 4;
                    int a = b[i + 3];
                    if (a == 0) continue;
                    float bl = b[i] / 255f, gr = b[i + 1] / 255f, rd = b[i + 2] / 255f;
                    float max = Math.Max(rd, Math.Max(gr, bl)), min = Math.Min(rd, Math.Min(gr, bl));
                    float lum = 0.299f * rd + 0.587f * gr + 0.114f * bl;
                    float sat = max > 0 ? (max - min) / max : 0;
                    // where on the palette this pixel sits: along the pointer, top-left to bottom-right
                    float t = (x + y) / (float)(w + h - 2);
                    Color edge = Along(t);
                    Color c;
                    if (sat > 0.35f)
                    {
                        // a coloured part (the busy ring): the palette, its light and dark
                        // kept — darker turns to the first colour, lighter to the last
                        var p = Along((lum - 0.25f) / 0.55f);
                        c = Mix(p, Color.White, Math.Max(0, lum - 0.8f) * 2);
                    }
                    else
                    {
                        // light → the deep body, dark → the neon edge
                        c = Mix(edge, body, lum);
                        // the soft shadow becomes a glow: a little stronger, in the palette
                        if (lum < 0.25f && a < 230) a = Math.Min(255, (int)(a * 1.5f) + 6);
                    }
                    b[i] = c.B;
                    b[i + 1] = c.G;
                    b[i + 2] = c.R;
                    b[i + 3] = (byte)a;
                }
            }
            Glow(b, px, w, h, solid);
        }

        // a soft neon glow around the pointer, a couple of pixels wide (more at the
        // bigger sizes), in the palette — so the dark body reads on a dark screen too
        private static void Glow(byte[] b, int px, int w, int h, byte[] solid)
        {
            int r = Math.Max(2, (int)Math.Round(w / 14f));
            for (int row = 0; row < h; row++)
            {
                int y = h - 1 - row;
                for (int x = 0; x < w; x++)
                {
                    int k = row * w + x;
                    if (solid[k] > 40) continue;
                    // the nearest solid pixel
                    float best = r + 1;
                    for (int dy = -r; dy <= r && best > 1; dy++)
                    {
                        int rr = row + dy;
                        if (rr < 0 || rr >= h) continue;
                        for (int dx = -r; dx <= r; dx++)
                        {
                            int xx = x + dx;
                            if (xx < 0 || xx >= w || solid[rr * w + xx] < 160) continue;
                            float d = (float)Math.Sqrt(dx * dx + dy * dy);
                            if (d < best) best = d;
                        }
                    }
                    if (best > r) continue;
                    float k2 = 1 - (best - 1) / r;
                    int ga = (int)(150 * k2 * k2);
                    int i = px + k * 4;
                    if (ga <= b[i + 3]) continue;
                    var c = Along((x + y) / (float)(w + h - 2));
                    b[i] = c.B;
                    b[i + 1] = c.G;
                    b[i + 2] = c.R;
                    b[i + 3] = (byte)ga;
                }
            }
        }

        private static Color Along(float t)
        {
            t = Math.Max(0, Math.Min(1, t));
            return t < 0.5f ? Mix(_c1, _c2, t * 2) : Mix(_c2, _c3, (t - 0.5f) * 2);
        }

        private static Color Mix(Color a, Color b, float k)
        {
            k = Math.Max(0, Math.Min(1, k));
            return Color.FromArgb((int)(a.R + (b.R - a.R) * k), (int)(a.G + (b.G - a.G) * k), (int)(a.B + (b.B - a.B) * k));
        }

        // ---------- a sheet of all of them, to look at (RezonansHost --cursor-sheet) ----------

        internal static void Sheet(string outPng, string c1, string c2, string c3, string style = "original")
        {
            lock (CursorLock) SheetCore(outPng, c1, c2, c3, style == "authentic");
        }

        private static void SheetCore(string outPng, string c1, string c2, string c3, bool authentic)
        {
            SetColors(c1, c2, c3);
            var dir = Path.GetDirectoryName(Path.GetFullPath(outPng));
            var files = Write(dir, authentic);
            int cell = 96, cols = 6, rows = (Stock.Length + cols - 1) / cols;
            using (var sheet = new Bitmap(cols * cell * 2, rows * cell))
            using (var g = Graphics.FromImage(sheet))
            {
                // the left half on dark, the right half on white: they must read on both
                g.Clear(Color.FromArgb(24, 18, 40));
                using (var white = new SolidBrush(Color.FromArgb(246, 246, 250))) g.FillRectangle(white, cols * cell, 0, cols * cell, rows * cell);
                for (int i = 0; i < Stock.Length; i++)
                {
                    if (!files.TryGetValue(Stock[i][0], out var f)) continue;
                    using (var bmp = Preview(File.ReadAllBytes(f), 64))
                    {
                        if (bmp == null) continue;
                        int x = (i % cols) * cell, y = (i / cols) * cell;
                        g.DrawImage(bmp, x + 16, y + 16, 64, 64);
                        g.DrawImage(bmp, cols * cell + x + 16, y + 16, 64, 64);
                    }
                }
                sheet.Save(outPng, ImageFormat.Png);
            }
        }

        // the 64 px image of a .cur (or of the 6th frame of an .ani), as a picture
        private static Bitmap Preview(byte[] b, int want)
        {
            if (b.Length < 6) return null;
            int at = 0, len = b.Length;
            if (b[0] == 'R')
            {
                int found = 0;
                for (int i = 12; i + 8 < b.Length; i++)
                    if (b[i] == 'i' && b[i + 1] == 'c' && b[i + 2] == 'o' && b[i + 3] == 'n' && ++found == 6)
                    {
                        len = BitConverter.ToInt32(b, i + 4);
                        at = i + 8;
                        break;
                    }
                if (at == 0) return null;
            }
            if (len < 6 || (long)at + len > b.Length) return null;
            int count = BitConverter.ToUInt16(b, at + 4);
            int bestOff = -1, bestDist = int.MaxValue;
            for (int i = 0; i < count; i++)
            {
                int e = at + 6 + 16 * i;
                if (e + 16 > at + len) break;
                int off = at + BitConverter.ToInt32(b, e + 12);
                if (off < at || off > at + len - 40 || BitConverter.ToInt32(b, off) != 40 || BitConverter.ToUInt16(b, off + 14) != 32) continue;
                int w = BitConverter.ToInt32(b, off + 4), h = BitConverter.ToInt32(b, off + 8) / 2;
                if (w < 1 || h < 1 || w > 256 || h > 256 || off + 40 + w * h * 4 > at + len) continue;
                int dist = Math.Abs(w - want);
                if (dist < bestDist) { bestDist = dist; bestOff = off; }
            }
            if (bestOff != -1)
            {
                int off = bestOff;
                int w = BitConverter.ToInt32(b, off + 4), h = BitConverter.ToInt32(b, off + 8) / 2;
                int px = off + BitConverter.ToInt32(b, off);
                var bmp = new Bitmap(w, h, PixelFormat.Format32bppArgb);
                for (int row = 0; row < h; row++)
                    for (int x = 0; x < w; x++)
                    {
                        int p = px + (row * w + x) * 4;
                        bmp.SetPixel(x, h - 1 - row, Color.FromArgb(b[p + 3], b[p + 2], b[p + 1], b[p]));
                    }
                return bmp;
            }
            return null;
        }

        [DllImport("user32.dll", SetLastError = true)] private static extern bool SystemParametersInfo(uint action, uint param, IntPtr pv, uint winIni);
    }
}
