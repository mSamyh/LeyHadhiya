import { useNavigate, Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Droplet, Home, ArrowRight, Compass } from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { BottomNav } from "@/components/BottomNav";

const NotFound = () => {
  const navigate = useNavigate();

  return (
    <div className="min-h-screen bg-background flex flex-col overflow-x-hidden">
      <AppHeader />
      <main className="flex-1 flex items-center justify-center px-4 pt-6 pb-[calc(7.5rem+env(safe-area-inset-bottom))] lg:pb-12">
        <div className="w-full max-w-sm flutter-card rounded-[28px] px-6 py-8 text-center">
          <div className="relative mx-auto h-20 w-20">
            <div className="h-20 w-20 rounded-full bg-primary/10 ring-4 ring-primary/10 flex items-center justify-center">
              <Droplet className="h-9 w-9 text-primary fill-primary/20" />
            </div>
            <span className="absolute -bottom-1 -right-1 h-8 w-8 rounded-full bg-card border border-black/[0.06] dark:border-white/[0.08] flex items-center justify-center">
              <Compass className="h-4 w-4 text-primary" />
            </span>
          </div>

          <p className="mt-5 font-display text-[11px] font-bold uppercase tracking-[0.2em] text-primary">Error 404</p>
          <h1 className="mt-1.5 font-display text-2xl font-extrabold tracking-tight text-foreground">Page not found</h1>
          <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
            The page you're looking for doesn't exist or has been moved.
          </p>

          <Button
            onClick={() => navigate("/")}
            className="mt-6 w-full h-12 rounded-full font-display font-bold"
          >
            <Home className="h-4 w-4" />
            Back to Home
          </Button>
          <Link
            to="/blood-requests"
            className="mt-2 inline-flex w-full items-center justify-center gap-1.5 min-h-[44px] rounded-full text-sm font-display font-bold text-primary hover:bg-primary/5 transition-colors"
          >
            View Blood Requests
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </main>
      <BottomNav />
    </div>
  );
};

export default NotFound;
