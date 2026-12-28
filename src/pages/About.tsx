import { AppHeader } from "@/components/AppHeader";
import { BottomNav } from "@/components/BottomNav";
import { ContactAdminForm } from "@/components/ContactAdminForm";
import BloodCompatibilityChecker from "@/components/BloodCompatibilityChecker";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Heart, Droplet, Users, ShieldCheck, FileText, CheckCircle2 } from "lucide-react";

const About = () => {
  return (
    <div className="min-h-screen bg-background pb-[calc(9.5rem+env(safe-area-inset-bottom))] lg:pb-12">
      <AppHeader />

      <main className="container mx-auto px-4 py-6 max-w-2xl">
        <div className="space-y-5">
          {/* DailyFlutterUI Hero Section */}
          <section className="rounded-[28px] bg-primary text-white p-6 sm:p-8 text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-white/15 mb-4">
              <Droplet className="h-7 w-7 text-white fill-white/30" />
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight mb-2">
              About LeyHadhiya
            </h1>
            <p className="text-sm text-white/85 max-w-md mx-auto leading-relaxed">
              A community-driven blood donation platform connecting voluntary blood donors with patients and hospitals across every atoll of the Maldives.
            </p>
          </section>

          {/* What is LeyHadhiya */}
          <Card className="rounded-[24px] border-black/[0.06] dark:border-white/[0.08]">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2.5 font-display text-lg">
                <div className="h-9 w-9 rounded-2xl bg-primary/10 flex items-center justify-center">
                  <Heart className="h-4 w-4 text-primary" />
                </div>
                What is LeyHadhiya?
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-sm text-muted-foreground leading-relaxed">
                LeyHadhiya is a voluntary community blood donation network built to make finding compatible blood donors faster and easier across Malé and the outer atolls.
              </p>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Anyone can browse the donor directory, explore blood group insights, and check compatibility without creating an account. Registered donors can track their 90-day eligibility, log donations, earn partner rewards, and receive targeted SMS alerts for urgent local needs.
              </p>
            </CardContent>
          </Card>

          {/* Why Blood Donation Matters */}
          <Card className="rounded-[24px] border-black/[0.06] dark:border-white/[0.08]">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2.5 font-display text-lg">
                <div className="h-9 w-9 rounded-2xl bg-primary/10 flex items-center justify-center">
                  <Users className="h-4 w-4 text-primary" />
                </div>
                Why Blood Donation Matters
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-sm text-muted-foreground leading-relaxed">
                Blood cannot be manufactured — it can only come from generous voluntary donors. A single blood donation can help save up to three lives during emergencies, surgeries, and ongoing treatments.
              </p>
              <div className="p-4 rounded-2xl bg-primary/[0.06] border border-primary/15">
                <p className="text-sm font-medium text-foreground">
                  Your single act of kindness can make the difference between life and death.
                </p>
              </div>
            </CardContent>
          </Card>

          {/* Privacy Promise */}
          <Card id="privacy" className="rounded-[24px] border-black/[0.06] dark:border-white/[0.08]">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2.5 font-display text-lg">
                <div className="h-9 w-9 rounded-2xl bg-emerald-500/12 flex items-center justify-center">
                  <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                </div>
                Privacy Policy
              </CardTitle>
              <CardDescription className="text-xs">
                Minimal data, zero tracking, built purely for community blood coordination
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-sm text-muted-foreground leading-relaxed">
              <ul className="space-y-2.5">
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <span>
                    <strong className="text-foreground">We do not collect, track, sell, or store unnecessary personal information.</strong> No third-party ad trackers, no data brokers, and no personal profiling.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <span>
                    <strong className="text-foreground">Browse freely without signing in.</strong> Viewing the donor directory, Insights, and Compatibility Match requires no account or personal data.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <span>
                    <strong className="text-foreground">OTP verification for blood requests only.</strong> Posting an emergency blood request uses Maldives mobile OTP verification solely to prevent spam or false requests and to coordinate donor responses.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <span>
                    <strong className="text-foreground">Voluntary donor details only.</strong> Donor profiles store only what you choose to share to connect with patients in need (display name or nickname, blood group, island/atoll, contact number, and availability). You can hide your profile or opt out of SMS alerts anytime in Settings or by replying <code className="px-1.5 py-0.5 rounded bg-muted text-foreground text-xs font-mono">STOP</code>.
                  </span>
                </li>
              </ul>
            </CardContent>
          </Card>

          {/* Terms of Use */}
          <Card id="terms" className="rounded-[24px] border-black/[0.06] dark:border-white/[0.08]">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2.5 font-display text-lg">
                <div className="h-9 w-9 rounded-2xl bg-sky-500/12 flex items-center justify-center">
                  <FileText className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                </div>
                Terms of Use
              </CardTitle>
              <CardDescription className="text-xs">
                Simple, transparent community guidelines
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5 text-sm text-muted-foreground leading-relaxed">
              <p>
                <strong className="text-foreground">Voluntary coordination only:</strong> LeyHadhiya is a community directory and alert tool. It does not provide medical advice, screen blood, or replace hospital blood bank procedures. Always follow qualified medical staff guidance before donating or receiving blood.
              </p>
              <p>
                <strong className="text-foreground">Genuine requests &amp; respectful contact:</strong> Blood requests must be genuine and verified via mobile OTP. Donor contact details must only be used for blood donation coordination — spam, harassment, or commercial misuse is strictly prohibited.
              </p>
              <p>
                <strong className="text-foreground">Full control:</strong> You may pause availability, switch to Receiver Only, opt out of SMS notifications, or request permanent account removal at any time via Contact Admin below.
              </p>
            </CardContent>
          </Card>

          {/* Blood Compatibility Checker */}
          <BloodCompatibilityChecker />

          {/* Contact Admin */}
          <Card className="rounded-[24px] border-black/[0.06] dark:border-white/[0.08]">
            <CardHeader className="pb-3">
              <CardTitle className="font-display text-lg">Contact Admin</CardTitle>
              <CardDescription className="text-sm">
                Have questions or want your data removed? Send us a message.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ContactAdminForm />
            </CardContent>
          </Card>
        </div>
      </main>

      <BottomNav />
    </div>
  );
};

export default About;
