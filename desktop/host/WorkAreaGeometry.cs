using System;

namespace Rezonans
{
    internal static class WorkAreaGeometry
    {
        internal static Native.RECT Fit(Native.RECT frame, Native.RECT work)
        {
            int height = Math.Min(frame.Bottom - frame.Top, work.Bottom - work.Top);
            if (height <= 0) return frame;
            frame.Top = Math.Max(work.Top, Math.Min(frame.Top, work.Bottom - height));
            frame.Bottom = frame.Top + height;
            return frame;
        }
        internal static bool SelfTest()
        {
            var work = new Native.RECT { Left = -1920, Top = -1040, Right = 0, Bottom = -40 };
            Func<int, int, int, int, bool> test = (top, bottom, expectTop, expectBottom) =>
            {
                var fit = Fit(new Native.RECT { Left = -1700, Right = -200, Top = top, Bottom = bottom }, work);
                return fit.Top == expectTop && fit.Bottom == expectBottom && fit.Left == -1700 && fit.Right == -200;
            };
            return test(-1100, -600, -1040, -540) && // caption under top strip
                   test(-500, 0, -540, -40) &&       // bottom under taskbar
                   test(-900, -450, -900, -450) &&   // already visible
                   test(-1200, 0, -1040, -40);       // taller than workspace
        }
    }
}
