import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import {
  ArrowRight,
  ChartNoAxesColumnIncreasing,
  Eye,
  EyeOff,
  Headset,
  LockKeyhole,
  LogIn,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Store,
  UserRound,
  UsersRound,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import { useAuthStore } from '@/stores/auth'
import { env } from '@/lib/env'
import { ApiError } from '@/lib/api/errors'
import { toast } from '@/components/ui/sonner'

const features: { icon: LucideIcon; label: string }[] = [
  { icon: ShoppingBag, label: 'Fast & Easy Sales' },
  { icon: ChartNoAxesColumnIncreasing, label: 'Real-Time Reports' },
  { icon: Store, label: 'Multi-Branch Support' },
  { icon: UsersRound, label: 'Secure & Reliable' },
]

/** CSS-only stand-in for the template's framer-motion entrance animations. */
const rise = (delay: number) => ({
  animationDelay: `${delay}s`,
  animationFillMode: 'both' as const,
})

export function LoginPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const login = useAuthStore((s) => s.login)

  const [showPassword, setShowPassword] = useState(false)
  const [rememberMe, setRememberMe] = useState(true)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')

  const loginMutation = useMutation({
    mutationFn: (input: { email: string; password: string; remember: boolean }) =>
      login(input),
    onSuccess: () => {
      setError('')
      const to = (location.state as { from?: string } | null)?.from ?? '/dashboard'
      navigate(to, { replace: true })
    },
    onError: (err: unknown) => {
      if (err instanceof ApiError) {
        setError(err.firstError ?? err.message)
      } else {
        setError('Unable to sign in. Please try again.')
      }
    },
  })

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError('')
    if (loginMutation.isPending) return
    loginMutation.mutate({ email, password, remember: rememberMe })
  }

  return (
    <main className="min-h-screen bg-[#080522] text-white lg:flex">
      {/* LEFT BRANDING SECTION */}
      <section className="relative hidden min-h-[720px] w-full flex-col overflow-hidden lg:flex lg:min-h-screen lg:w-[61%]">
        {/* Ambient fallback background (visible until a photo is added) */}
        <div
          className="absolute inset-0"
          style={{
            backgroundImage:
              'radial-gradient(circle at 12% 28%, rgba(124,58,237,0.38), transparent 48%),' +
              'radial-gradient(circle at 88% 72%, rgba(37,99,235,0.3), transparent 46%),' +
              'repeating-linear-gradient(115deg, rgba(255,255,255,0.035) 0px, rgba(255,255,255,0.035) 2px, transparent 2px, transparent 58px)',
          }}
        />

        {/* Background image — drop a photo here to replace the ambient background */}
        <div
          className="absolute inset-0 bg-cover bg-center"
          style={{ backgroundImage: "url('/images/retail-store.jpg')" }}
        />

        {/* Dark overlays */}
        <div className="absolute inset-0 bg-gradient-to-r from-[#080522]/95 via-[#100832]/75 to-[#17064c]/55" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#080522] via-transparent to-[#080522]/30" />

        {/* Branding */}
        <div className="relative z-10 flex items-center gap-3 px-7 pt-8 lg:px-12 lg:pt-10">
          <div className="flex items-center gap-2">
            <div className="relative">
              <ShoppingCart size={48} strokeWidth={2.5} className="text-white" />
              <span className="absolute -bottom-1 right-0 h-2 w-8 rounded-full bg-orange-500" />
            </div>

            <div>
              <div className="flex items-center gap-2">
                <span className="text-4xl font-black tracking-tight">
                  {env.appName}
                </span>
              </div>
              <p className="text-sm font-medium tracking-wide text-white/85">
                Sales Management System
              </p>
            </div>
          </div>
        </div>

        {/* Marketing content */}
        <div className="relative z-10 flex flex-1 flex-col justify-center px-7 pb-12 pt-16 lg:px-14 lg:pt-10">
          <div
            className="animate-slide-up max-w-[590px]"
            style={rise(0)}
          >
            <p className="mb-5 inline-flex items-center gap-2 rounded-full border border-purple-300/30 bg-purple-500/15 px-4 py-2 text-xs font-semibold uppercase tracking-[0.2em] text-purple-200">
              <Zap size={15} className="text-orange-400" />
              The smarter way to manage sales
            </p>

            <h1 className="text-5xl font-black leading-[1.08] tracking-tight sm:text-6xl lg:text-[64px]">
              Manage Your
              <br />
              Sales Business
              <br />
              <span className="italic text-orange-400">with Ease.</span>
            </h1>

            <div className="mt-6 h-1 w-48 rounded-full bg-orange-500" />

            <p className="mt-7 max-w-[470px] text-lg leading-8 text-white/85">
              A complete, powerful and intelligent POS solution for your store,
              supermarket, pharmacy and retail business.
            </p>

            {/* Features */}
            <div className="mt-9 space-y-4">
              {features.map((feature, index) => {
                const Icon = feature.icon

                return (
                  <div
                    key={feature.label}
                    className="animate-slide-up flex items-center gap-4"
                    style={rise(0.2 + index * 0.12)}
                  >
                    <div className="flex h-11 w-11 items-center justify-center rounded-full bg-gradient-to-br from-purple-600 to-violet-900 shadow-lg shadow-purple-900/40">
                      <Icon size={21} />
                    </div>

                    <span className="text-base font-medium sm:text-lg">
                      {feature.label}
                    </span>
                  </div>
                )
              })}
            </div>
          </div>

          {/* Statistics */}
          <div
            className="animate-slide-up mt-12 grid max-w-[690px] grid-cols-3 rounded-2xl border border-white/25 bg-[#130c3b]/75 p-4 shadow-2xl backdrop-blur-xl sm:p-6"
            style={rise(0.65)}
          >
            <div className="border-r border-white/25 text-center">
              <ShoppingBag className="mx-auto mb-2 text-purple-400" size={29} />
              <p className="text-xl font-bold sm:text-2xl">2,500+</p>
              <p className="text-xs text-white/70 sm:text-sm">Active Stores</p>
            </div>

            <div className="border-r border-white/25 text-center">
              <UsersRound className="mx-auto mb-2 text-purple-400" size={29} />
              <p className="text-xl font-bold sm:text-2xl">150K+</p>
              <p className="text-xs text-white/70 sm:text-sm">Customers</p>
            </div>

            <div className="text-center">
              <ShieldCheck className="mx-auto mb-2 text-purple-400" size={29} />
              <p className="text-xl font-bold sm:text-2xl">99.9%</p>
              <p className="text-xs text-white/70 sm:text-sm">Reliability</p>
            </div>
          </div>
        </div>

        {/* Left footer */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 px-7 py-5 text-xs text-white/60 lg:px-12">
          <span>© 2026 {env.appName}. All rights reserved.</span>
          <span>
            Powered by{' '}
            <strong className="text-orange-400">{env.appName}</strong>
          </span>
        </div>
      </section>

      {/* RIGHT LOGIN SECTION */}
      <section className="relative flex min-h-screen w-full flex-col items-center justify-center overflow-hidden bg-gradient-to-br from-[#110735] via-[#1b0755] to-[#090326] px-4 py-8 sm:px-5 sm:py-12 lg:w-[39%] lg:px-10">
        {/* Decorative background */}
        <div className="absolute -right-32 -top-32 h-96 w-96 rounded-full bg-purple-600/20 blur-[100px]" />
        <div className="absolute -bottom-32 -left-32 h-96 w-96 rounded-full bg-violet-600/20 blur-[100px]" />

        <div className="relative z-10 w-full max-w-[490px]">
          {/* Compact brand header for screens where the hero image is hidden */}
          <div className="mb-8 flex items-center justify-center gap-2 lg:hidden">
            <div className="relative">
              <ShoppingCart size={38} strokeWidth={2.5} className="text-white" />
              <span className="absolute -bottom-1 right-0 h-1.5 w-6 rounded-full bg-orange-500" />
            </div>
            <span className="text-3xl font-black tracking-tight">{env.appName}</span>
          </div>

          <p className="mb-8 text-center text-sm font-semibold italic text-white/90 sm:text-base lg:text-right">
            Smarter Sales. <span className="text-orange-400">Greater Growth.</span>
          </p>

          {/* Login Card */}
          <div
            className="animate-slide-up rounded-[28px] bg-white p-6 text-[#100b45] shadow-[0_25px_80px_rgba(0,0,0,0.35)] sm:p-10"
            style={rise(0.1)}
          >
            {/* Login Logo */}
            <div className="mb-9 flex justify-center">
              <div className="flex items-center gap-2">
                <ShoppingCart size={43} strokeWidth={2.5} className="text-[#180b70]" />
                <span className="text-4xl font-black tracking-tight">
                  {env.appName}
                </span>
              </div>
            </div>

            <div className="mb-8 text-center">
              <h2 className="text-3xl font-extrabold tracking-tight">Welcome Back!</h2>
              <p className="mt-2 text-sm text-slate-500 sm:text-base">
                Sign in to your account to continue
              </p>
            </div>

            {/* Login Form */}
            <form onSubmit={handleSubmit} className="space-y-5">
              {/* Email */}
              <div className="relative">
                <UserRound
                  className="absolute left-5 top-1/2 -translate-y-1/2 text-[#3511a0]"
                  size={22}
                />
                <input
                  type="text"
                  autoComplete="username"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email Address or Username"
                  className="h-[68px] w-full rounded-2xl border-2 border-[#dedaf1] bg-[#faf9ff] pl-14 pr-5 text-sm text-slate-900 outline-none transition-all placeholder:text-slate-500 focus:border-purple-600 focus:ring-4 focus:ring-purple-100"
                />
              </div>

              {/* Password */}
              <div className="relative">
                <LockKeyhole
                  className="absolute left-5 top-1/2 -translate-y-1/2 text-[#3511a0]"
                  size={22}
                />
                <input
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password"
                  className="h-[68px] w-full rounded-2xl border-2 border-[#dedaf1] bg-[#faf9ff] pl-14 pr-14 text-sm text-slate-900 outline-none transition-all placeholder:text-slate-500 focus:border-purple-600 focus:ring-4 focus:ring-purple-100"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-purple-700"
                >
                  {showPassword ? <EyeOff size={22} /> : <Eye size={22} />}
                </button>
              </div>

              {/* Remember and Forgot */}
              <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
                <label className="flex cursor-pointer items-center gap-2 font-medium">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="h-5 w-5 accent-purple-700"
                  />
                  Remember Me
                </label>

                <Link
                  to="/forgot-password"
                  className="font-semibold text-purple-700 hover:text-purple-900"
                >
                  Forgot Password?
                </Link>
              </div>

              {/* Error message */}
              {error && (
                <div
                  role="alert"
                  className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700"
                >
                  {error}
                </div>
              )}

              {/* Sign In Button */}
              <button
                type="submit"
                disabled={loginMutation.isPending}
                className="flex h-[66px] w-full items-center justify-center gap-3 rounded-2xl bg-gradient-to-r from-[#4b00d0] to-[#8000f5] text-lg font-bold text-white shadow-lg shadow-purple-500/25 transition-all hover:-translate-y-0.5 hover:shadow-xl hover:shadow-purple-500/30 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <LogIn size={24} />
                {loginMutation.isPending ? 'Signing In...' : 'Sign In'}
              </button>

              {/* Divider */}
              <div className="flex items-center gap-4 py-1">
                <div className="h-px flex-1 bg-slate-200" />
                <span className="text-sm font-medium text-slate-500">or</span>
                <div className="h-px flex-1 bg-slate-200" />
              </div>

              {/* Google Login */}
              <button
                type="button"
                onClick={() =>
                  toast.info('Google sign-in is not available for this workspace yet.')
                }
                className="flex h-[62px] w-full items-center justify-center gap-3 rounded-2xl border-2 border-[#dedaf1] bg-white text-base font-semibold text-slate-700 transition-all hover:-translate-y-0.5 hover:border-purple-300 hover:bg-[#faf9ff]"
              >
                <GoogleIcon />
                Continue with Google
              </button>

              {/* Register link */}
              <p className="text-center text-sm text-slate-500">
                Don&apos;t have an account?{' '}
                <Link to="/register" className="font-semibold text-purple-700 hover:text-purple-900">
                  Create one here
                </Link>
              </p>
            </form>
          </div>

          {/* Support link */}
          <Link
            to="/docs"
            className="mt-7 flex items-center justify-center gap-2 text-sm text-white/70 transition-colors hover:text-white"
          >
            <Headset size={17} />
            Need help? Visit the support center
            <ArrowRight size={15} />
          </Link>
        </div>
      </section>
    </main>
  )
}

function GoogleIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5">
      <path
        fill="#4285F4"
        d="M22.12 12.23c0-.71-.06-1.4-.18-2.06H12v3.91h5.66a4.84 4.84 0 0 1-2.1 3.17v2.63h3.4c1.99-1.83 3.16-4.53 3.16-7.65Z"
      />
      <path
        fill="#34A853"
        d="M12 22.5c2.84 0 5.22-.94 6.96-2.55l-3.4-2.63c-.94.63-2.15 1-3.56 1-2.74 0-5.06-1.85-5.89-4.34H2.6v2.73A10.5 10.5 0 0 0 12 22.5Z"
      />
      <path
        fill="#FBBC05"
        d="M6.11 13.98a6.3 6.3 0 0 1 0-3.96V7.29H2.6a10.5 10.5 0 0 0 0 9.42l3.51-2.73Z"
      />
      <path
        fill="#EA4335"
        d="M12 5.68c1.54 0 2.92.53 4.01 1.57l3.01-3.01A10.08 10.08 0 0 0 12 1.5a10.5 10.5 0 0 0-9.4 5.79l3.51 2.73C6.94 7.53 9.26 5.68 12 5.68Z"
      />
    </svg>
  )
}
