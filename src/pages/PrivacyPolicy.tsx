import { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { AppHeader } from "@/components/AppHeader";
import { BottomNav } from "@/components/BottomNav";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Droplet, ShieldCheck, Database, Eye, Lock, Trash2, Mail, Phone, Users } from "lucide-react";

const PrivacyPolicy = () => {
  const location = useLocation();

  useEffect(() => {
    document.title = "Privacy Policy & Account Deletion — LeyHadhiya";
    if (location.hash) {
      const id = location.hash.replace("#", "");
      const el = document.getElementById(id);
      if (el) {
        requestAnimationFrame(() => el.scrollIntoView({ behavior: "smooth", block: "start" }));
      }
    } else {
      window.scrollTo(0, 0);
    }
    return () => {
      document.title = "LeyHadhiya — Maldives Blood Donors Network";
    };
  }, [location.hash]);

  return (
    <div className="min-h-screen bg-background pb-[calc(9.5rem+env(safe-area-inset-bottom))] lg:pb-12">
      <AppHeader />

      <main className="container mx-auto px-4 py-6 max-w-2xl">
        <div className="space-y-5">
          <section className="rounded-[28px] bg-primary text-white p-6 sm:p-8 text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-white/15 mb-4">
              <Droplet className="h-7 w-7 text-white fill-white/30" />
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight mb-2">
              Privacy Policy
            </h1>
            <p className="text-sm text-white/85 max-w-md mx-auto leading-relaxed">
              How LeyHadhiya collects, uses, and deletes information for the Maldives blood donor network.
            </p>
            <p className="mt-3 text-xs text-white/70">Last updated: 27 December 2026</p>
          </section>

          <Card className="rounded-[24px] border-black/[0.06] dark:border-white/[0.08]">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2.5 font-display text-lg">
                <div className="h-9 w-9 rounded-2xl bg-primary/10 flex items-center justify-center">
                  <ShieldCheck className="h-4 w-4 text-primary" />
                </div>
                Who this policy covers
              </CardTitle>
              <CardDescription className="text-xs">
                LeyHadhiya website and the LeyHadhiya Android app
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-sm text-muted-foreground leading-relaxed">
              <p>
                LeyHadhiya is a community blood donation network that connects voluntary blood donors with people who need blood across the Maldives. This policy applies to{" "}
                <a className="text-primary font-medium" href="https://leyhadhiya.com">leyhadhiya.com</a>{" "}
                and the LeyHadhiya Android app (<span className="font-medium text-foreground">com.leyhadhiya.app</span>).
              </p>
              <p>
                You can browse the donor directory, blood requests, and blood stock without creating an account. An account is created when you sign in with a Maldives mobile number and a one-time password (OTP).
              </p>
            </CardContent>
          </Card>

          <Card className="rounded-[24px] border-black/[0.06] dark:border-white/[0.08]">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2.5 font-display text-lg">
                <div className="h-9 w-9 rounded-2xl bg-primary/10 flex items-center justify-center">
                  <Database className="h-4 w-4 text-primary" />
                </div>
                What we collect
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm text-muted-foreground leading-relaxed">
              <ul className="space-y-2.5 list-disc pl-5">
                <li>
                  <strong className="text-foreground">Name.</strong> The name or nickname shown on a donor profile or included in a blood request.
                </li>
                <li>
                  <strong className="text-foreground">Maldives mobile number.</strong> Used to send a one-time password for sign-in, and to coordinate blood donor contact and SMS alerts.
                </li>
                <li>
                  <strong className="text-foreground">Blood group.</strong> Used to match donors with compatible requests.
                </li>
                <li>
                  <strong className="text-foreground">Atoll and island.</strong> Used to show donors and requests by location.
                </li>
                <li>
                  <strong className="text-foreground">Optional donation dates.</strong> Last donation date and donation history you choose to record, used to show the 90-day eligibility cooldown.
                </li>
                <li>
                  <strong className="text-foreground">Blood request details.</strong> When a request is posted, details such as patient name, hospital, blood group, units needed, and a contact name and phone number.
                </li>
                <li>
                  <strong className="text-foreground">Availability and account status.</strong> Whether a donor is available, unavailable, or reserved, and notification preferences.
                </li>
              </ul>
              <p>
                The Android app stores your sign-in session on the device so you stay signed in. It does not ask for location permission, contacts, camera, or advertising identifiers.
              </p>
            </CardContent>
          </Card>

          <Card className="rounded-[24px] border-black/[0.06] dark:border-white/[0.08]">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2.5 font-display text-lg">
                <div className="h-9 w-9 rounded-2xl bg-primary/10 flex items-center justify-center">
                  <Eye className="h-4 w-4 text-primary" />
                </div>
                How we use it
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm text-muted-foreground leading-relaxed">
              <p>
                We use this information only to connect blood donors and requesters in the Maldives: to verify sign-in, show donor profiles, match blood groups and locations, coordinate requests, and send relevant SMS alerts.
              </p>
              <p>
                <strong className="text-foreground">Zero ad tracking. Zero selling of data.</strong> LeyHadhiya does not use third-party advertising trackers, does not sell personal data, and does not share it with data brokers.
              </p>
              <p>
                Donor contact details are shown so people can reach a donor about a genuine blood need. They must not be used for spam, harassment, or commercial purposes.
              </p>
            </CardContent>
          </Card>

          <Card className="rounded-[24px] border-black/[0.06] dark:border-white/[0.08]">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2.5 font-display text-lg">
                <div className="h-9 w-9 rounded-2xl bg-primary/10 flex items-center justify-center">
                  <Lock className="h-4 w-4 text-primary" />
                </div>
                Storage and sharing
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm text-muted-foreground leading-relaxed">
              <p>
                Account and donor records are stored with our hosting and database providers so the service can run. SMS one-time passwords and blood-request alerts are delivered through the LeyHadhiya SMS gateway to Maldives mobile networks.
              </p>
              <p>
                Public donor listings may show the details a donor chose to share, such as name, blood group, atoll or island, and contact number, so requesters can get in touch. You can change availability or ask us to hide or remove your profile.
              </p>
            </CardContent>
          </Card>

          <Card id="delete-account" className="rounded-[24px] border-black/[0.06] dark:border-white/[0.08] scroll-mt-24">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2.5 font-display text-lg">
                <div className="h-9 w-9 rounded-2xl bg-primary/10 flex items-center justify-center">
                  <Trash2 className="h-4 w-4 text-primary" />
                </div>
                Delete your account and data
              </CardTitle>
              <CardDescription className="text-xs">
                Request removal of your LeyHadhiya account and associated personal data
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-sm text-muted-foreground leading-relaxed">
              <p>
                If you created an account with your Maldives mobile number, you can ask us to delete that account and the personal data linked to it, including your donor profile, donation history, and related notifications.
              </p>
              <p>To request deletion:</p>
              <ol className="space-y-2 list-decimal pl-5">
                <li>
                  Email{" "}
                  <a className="text-primary font-medium" href="mailto:9799744@gmail.com?subject=LeyHadhiya%20account%20deletion">
                    9799744@gmail.com
                  </a>{" "}
                  with the subject “LeyHadhiya account deletion”, and include the Maldives mobile number registered on the account.
                </li>
                <li>
                  Or call or message{" "}
                  <a className="text-primary font-medium" href="tel:+9609799744">+960 9799744</a>{" "}
                  and ask for your account and data to be deleted.
                </li>
              </ol>
              <p>
                We will verify that the request comes from the registered mobile number, then delete the account and associated personal data. We aim to complete deletion within 30 days. Some records may be kept only where required by law, and then removed when that obligation ends.
              </p>
              <p>
                Deleting your account removes your sign-in and donor profile. It does not delete messages that were already delivered to other people’s phones.
              </p>
              <div className="flex flex-col sm:flex-row gap-2 pt-1">
                <a
                  href="mailto:9799744@gmail.com?subject=LeyHadhiya%20account%20deletion"
                  className="inline-flex items-center justify-center gap-2 rounded-2xl bg-primary text-white text-sm font-semibold px-4 py-3"
                >
                  <Mail className="h-4 w-4" />
                  Email deletion request
                </a>
                <a
                  href="tel:+9609799744"
                  className="inline-flex items-center justify-center gap-2 rounded-2xl border border-black/[0.08] dark:border-white/[0.12] text-sm font-semibold px-4 py-3 text-foreground"
                >
                  <Phone className="h-4 w-4" />
                  +960 9799744
                </a>
              </div>
            </CardContent>
          </Card>

          <Card className="rounded-[24px] border-black/[0.06] dark:border-white/[0.08]">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2.5 font-display text-lg">
                <div className="h-9 w-9 rounded-2xl bg-primary/10 flex items-center justify-center">
                  <Users className="h-4 w-4 text-primary" />
                </div>
                Contact
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm text-muted-foreground leading-relaxed">
              <p>
                Questions about privacy or your data:{" "}
                <a className="text-primary font-medium" href="mailto:9799744@gmail.com">9799744@gmail.com</a>
                {" · "}
                <a className="text-primary font-medium" href="tel:+9609799744">+960 9799744</a>
              </p>
              <p>
                See also{" "}
                <Link to="/about" className="text-primary font-medium">About LeyHadhiya</Link>
                {" · "}
                <Link to="/faq" className="text-primary font-medium">FAQ</Link>
              </p>
            </CardContent>
          </Card>
        </div>
      </main>

      <BottomNav />
    </div>
  );
};

export default PrivacyPolicy;
