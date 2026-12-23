import { useEffect, useMemo, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader,
  DialogTitle, DialogTrigger
} from "@/components/ui/dialog";
import { DestinationRoutePreview } from "@/components/DestinationRoutePreview";
import { ConvoyDestinationForm } from "@/components/ConvoyDestinationForm";
import { toast } from "sonner";
import {
  Navigation, Copy, MapPin, Users, ArrowLeft, Crown,
  Eye, Shield, UserMinus, Play, Square, AlertTriangle,
  Radio, Bell, RefreshCw, Route
} from "lucide-react";
import type { Convoy, ConvoyMember, Profile } from "@/types/convoy";
import { useConvoyPlaceSearch } from "@/hooks/use-convoy-place-search";
import { parseCoordinateSuggestion } from "@/lib/convoy-place-search";
import { isValidCoordinate } from "@/lib/convoy-position";
import { startConvoyTrip } from "@/lib/convoy-trip-start";
import {
  getQuickDestinationSuggestions,
  type DestinationSuggestion,
} from "@/lib/destination-suggestions";

type MemberWithProfile = ConvoyMember & { profiles: Profile | null };

export default function ConvoyDashboard() {
  const { id } = useParams<{ id: string }>();
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [convoy, setConvoy] = useState<Convoy | null>(null);
  const [members, setMembers] = useState<MemberWithProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [myRole, setMyRole] = useState<string | null>(null);
  const [destinationInput, setDestinationInput] = useState("");
  const [selectedCoords, setSelectedCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [settingDest, setSettingDest] = useState(false);
  const [startingConvoy, setStartingConvoy] = useState(false);
  const [destinationDialogOpen, setDestinationDialogOpen] = useState(false);
  const [regroupOpen, setRegroupOpen] = useState(false);
  const [regroupMessage, setRegroupMessage] = useState("");
  const quickDestinationSuggestions = useMemo(() => getQuickDestinationSuggestions(6), []);
  const { suggestions: destinationSuggestions, searching: searchingDest, failed: searchFailed } =
    useConvoyPlaceSearch(destinationInput, !selectedCoords);

  useEffect(() => {
    if (!id || !user) return;
    loadConvoy();
    loadMembers();

    const convoyChannel = supabase
      .channel(`convoy-${id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "convoys", filter: `id=eq.${id}` },
        () => loadConvoy()
      )
      .on("postgres_changes", { event: "*", schema: "public", table: "convoy_members", filter: `convoy_id=eq.${id}` },
        () => loadMembers()
      )
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "convoy_alerts", filter: `convoy_id=eq.${id}` },
        (payload) => {
          const alert = payload.new as { type?: string; message?: string | null };
          if (alert.type === "regroup") {
            toast.warning(alert.message || "Regroup called!", { duration: 8000 });
          } else {
            toast.info(alert.message || `Alert: ${alert.type}`);
          }
        }
      )
      .subscribe();

    return () => { supabase.removeChannel(convoyChannel); };
  }, [id, user]);

  // Redirect if not authenticated once auth resolved
  useEffect(() => {
    if (!authLoading && !user) {
      navigate("/login", { replace: true });
      setLoading(false);
    }
  }, [authLoading, user, navigate]);

  const destinationLat = convoy?.destination_lat;
  const destinationLng = convoy?.destination_lng;
  const hasDestinationCoordinates = destinationLat != null && destinationLng != null
    && isValidCoordinate(destinationLat, destinationLng);

  const loadConvoy = async () => {
    try {
      const { data, error } = await supabase.from("convoys").select("*").eq("id", id!).single();
      if (error) {
        toast.error(error.message || "Failed to load convoy");
        return;
      }

      setConvoy(data);
    } catch (error) {
      console.error("Failed to load convoy:", error);
      toast.error("Failed to load convoy");
    } finally {
      setLoading(false);
    }
  };

  const loadMembers = async () => {
    try {
      const { data, error } = await supabase.from("convoy_members").select("*").eq("convoy_id", id!);

      if (error) {
        if (error.code === "PGRST301" || error.code === "PGRST302" || error.code === "invalid_jwt") {
          toast.error("Session expired. Please sign in again.");
          await supabase.auth.signOut();
          navigate("/login");
        } else {
          toast.error(error.message || "Failed to load members");
        }
        return;
      }

      if (data && data.length > 0) {
        const userIds = data.map((m) => m.user_id);
        const { data: profiles } = await supabase.from("profiles").select("*").in("user_id", userIds);
        const profileById = new Map(profiles?.map((p) => [p.user_id, p]) || []);
        const withProfiles = data.map((m) => ({ ...m, profiles: profileById.get(m.user_id) || null }));
        setMembers(withProfiles as MemberWithProfile[]);
        const me = withProfiles.find((m) => m.user_id === user?.id);
        setMyRole(me?.role ?? null);
      } else {
        setMembers([]);
        setMyRole(null);
      }
    } catch (error) {
      console.error("Failed to load members:", error);
      toast.error("Failed to load members");
    }
  };

  const copyCode = async () => {
    if (convoy?.code) {
      try {
        await navigator.clipboard.writeText(convoy.code);
        toast.success("Code copied!");
      } catch {
        toast.error("Couldn't copy the code. Select it to copy manually.");
      }
    }
  };

  const handleStartConvoy = async () => {
    if (!id || !user || startingConvoy) return;
    setStartingConvoy(true);
    try {
      setConvoy(await startConvoyTrip(id, user.id));
      toast.success("Convoy is now active!");
    } catch {
      toast.error("Couldn't start the convoy. Check your connection and try again.");
    } finally {
      setStartingConvoy(false);
    }
  };

  const handleEndConvoy = async () => {
    await supabase.from("convoys").update({ status: "completed" }).eq("id", id!);
    await supabase.from("trip_events").insert({
      convoy_id: id!,
      event_type: "convoy.completed",
      user_id: user!.id,
    });
    toast.success("Convoy completed!");
  };

  const handleLeaveConvoy = async () => {
    await supabase.from("convoy_members").delete().eq("convoy_id", id!).eq("user_id", user!.id);
    await supabase.from("trip_events").insert({
      convoy_id: id!,
      event_type: "convoy.member_left",
      user_id: user!.id,
    });
    toast.info("You left the convoy");
    navigate("/");
  };

  const handleSetDestination = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedAddress = destinationInput.trim();
    if (!trimmedAddress) return;

    const coordinate = parseCoordinateSuggestion(trimmedAddress);
    const resolvedCoords = selectedCoords ?? (coordinate ? { lat: coordinate.lat, lng: coordinate.lon } : null);
    if (!resolvedCoords) {
      toast.error("Choose a destination from the results, enter coordinates, or pin it on the convoy map.");
      return;
    }

    setSettingDest(true);
    try {
      const { data, error } = await supabase.from("convoys").update({
        destination_address: trimmedAddress,
        destination_lat: resolvedCoords.lat,
        destination_lng: resolvedCoords.lng,
      }).eq("id", id!).select("*").single();
      if (error) throw error;
      setConvoy(data);
      setSelectedCoords(null);
      setDestinationInput("");
      setDestinationDialogOpen(false);
      const { error: eventError } = await supabase.from("trip_events").insert({
        convoy_id: id!,
        event_type: "convoy.destination_set",
        user_id: user!.id,
        payload: { address: trimmedAddress },
      });
      if (eventError) console.warn("Could not log destination change:", eventError.message);
      toast.success("Destination set!");
    } catch {
      toast.error("Failed to set destination");
    } finally {
      setSettingDest(false);
    }
  };

  const handleCallRegroup = async () => {
    try {
      await supabase.from("convoy_alerts").insert({
        convoy_id: id!,
        type: "regroup" as const,
        created_by: user!.id,
        message: regroupMessage || "Leader has called a regroup. Pull over safely.",
      });
      await supabase.from("trip_events").insert({
        convoy_id: id!,
        event_type: "convoy.regroup_called",
        user_id: user!.id,
        payload: { message: regroupMessage },
      });
      setRegroupOpen(false);
      setRegroupMessage("");
      toast.success("Regroup alert sent to all members!");
    } catch {
      toast.error("Failed to send regroup alert");
    }
  };

  const handleRemoveMember = async (memberId: string, memberUserId: string) => {
    try {
      await supabase.from("convoy_members").delete().eq("id", memberId);
      await supabase.from("trip_events").insert({
        convoy_id: id!,
        event_type: "convoy.member_left",
        user_id: memberUserId,
        payload: { removed_by: user!.id },
      });
      toast.success("Member removed");
    } catch {
      toast.error("Failed to remove member");
    }
  };

  const handleSelectSuggestion = ({ lat, lon, display_name }: DestinationSuggestion) => {
    if (lat === undefined || lon === undefined || !isValidCoordinate(lat, lon)) return;
    setDestinationInput(display_name);
    setSelectedCoords({ lat, lng: lon });
  };

  const isLeader = myRole === "leader" || convoy?.leader_id === user?.id;

  const roleIcon = (role: string) => {
    switch (role) {
      case "leader": return <Crown className="w-4 h-4 text-[hsl(var(--convoy-leader))]" />;
      case "sweep": return <Shield className="w-4 h-4 text-[hsl(var(--convoy-sweep))]" />;
      default: return <Eye className="w-4 h-4 text-[hsl(var(--convoy-follower))]" />;
    }
  };

  const statusColor = (status: string) => {
    switch (status) {
      case "active": return "bg-primary/10 text-primary";
      case "off_route": return "bg-accent/10 text-accent";
      case "arrived": return "bg-primary/10 text-primary";
      case "disconnected": return "bg-muted text-muted-foreground";
      default: return "bg-muted text-muted-foreground";
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="animate-pulse text-muted-foreground">Loading convoy...</div>
      </div>
    );
  }

  if (!convoy) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-background gap-4">
        <p className="text-muted-foreground">Convoy not found</p>
        <Button variant="outline" onClick={() => navigate("/")}>Go Home</Button>
      </div>
    );
  }

  const destinationForm = (
    <ConvoyDestinationForm
      value={destinationInput}
      onChange={(value) => { setDestinationInput(value); setSelectedCoords(null); }}
      onSelect={handleSelectSuggestion}
      onSubmit={handleSetDestination}
      suggestions={destinationSuggestions}
      quickPicks={quickDestinationSuggestions}
      searching={searchingDest}
      searchFailed={searchFailed}
      submitting={settingDest}
      submitLabel={convoy.destination_address ? "Save destination" : "Set destination"}
    />
  );

  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-20 border-b bg-card/95 backdrop-blur-sm">
        <div className="mx-auto flex min-h-16 max-w-6xl items-center justify-between gap-3 px-4 py-2 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Button variant="outline" size="icon" aria-label="Back to convoys" onClick={() => navigate("/")}>
              <ArrowLeft className="size-4" />
            </Button>
            <div className="min-w-0">
              <p className="hidden text-xs font-medium text-muted-foreground sm:block">Convoy overview</p>
              <h1 className="truncate text-xl font-semibold leading-tight tracking-tight">{convoy.name}</h1>
            </div>
            <Badge variant="outline" className="shrink-0 gap-1.5 capitalize">
              <span className={`size-2 rounded-full ${convoy.status === "active" ? "bg-primary" : "bg-muted-foreground"}`} aria-hidden="true" />
              {convoy.status}
            </Badge>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button variant="ghost" size="icon" aria-label="View convoy alerts" title="View alerts" onClick={() => navigate(`/convoy/${id}/alerts`)}>
              <Bell className="size-4" />
            </Button>
            <Button variant="outline" size="sm" onClick={copyCode} className="gap-2 font-mono"
              aria-label={`Copy convoy code ${convoy.code}`} title="Copy convoy code">
              <Copy className="size-3.5" />
              {convoy.code}
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl gap-5 px-4 py-5 sm:px-6 sm:py-7 md:grid-cols-[minmax(0,1fr)_15rem] md:items-start lg:grid-cols-[minmax(0,1fr)_19rem]">
        <Card className="overflow-hidden rounded-2xl shadow-sm" role="region" aria-labelledby="destination-heading">
          <CardHeader className="space-y-0 p-4 sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-3">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <MapPin className="size-5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h2 id="destination-heading" className="text-sm font-medium text-muted-foreground">Destination</h2>
                  <p className="mt-1 break-words text-xl font-semibold leading-tight tracking-tight sm:text-2xl">
                    {convoy.destination_address || "No destination yet"}
                  </p>
                </div>
              </div>
              {isLeader && convoy.destination_address && (
                <Dialog open={destinationDialogOpen} onOpenChange={(open) => {
                  setDestinationDialogOpen(open);
                  if (!open) { setDestinationInput(""); setSelectedCoords(null); }
                }}>
                  <DialogTrigger asChild>
                    <Button size="sm" variant="outline" className="shrink-0 gap-1.5">
                      <RefreshCw className="size-3.5" /> <span className="hidden lg:inline">Change</span>
                      <span className="sr-only lg:hidden">Change destination</span>
                    </Button>
                  </DialogTrigger>
                  <DialogContent className="max-h-[90dvh] overflow-y-auto">
                    <DialogHeader>
                      <DialogTitle>Update destination</DialogTitle>
                      <DialogDescription>Choose a search result or enter latitude, longitude.</DialogDescription>
                    </DialogHeader>
                    {destinationForm}
                  </DialogContent>
                </Dialog>
              )}
            </div>
          </CardHeader>
          <CardContent className="px-4 pb-4 sm:px-6 sm:pb-6">
            {convoy.destination_address ? (
              hasDestinationCoordinates ? (
                <DestinationRoutePreview
                  key={`${destinationLng},${destinationLat}`}
                  lat={destinationLat} lng={destinationLng}
                  address={convoy.destination_address}
                  plannerPath={`/convoy/${id}/map`}
                />
              ) : (
                <div className="space-y-3 rounded-xl border bg-muted/30 p-4">
                  <p className="text-sm text-muted-foreground">Set exact coordinates to show this destination on the map.</p>
                  <Button variant="outline" size="sm" onClick={() => navigate(`/convoy/${id}/map`)}>
                    <Navigation className="size-4" /> Open convoy map
                  </Button>
                </div>
              )
            ) : isLeader ? (
              <div className="space-y-3 rounded-xl border bg-muted/30 p-4">
                <p className="text-sm text-muted-foreground">Choose where the convoy is heading.</p>
                {destinationForm}
              </div>
            ) : (
              <p className="rounded-xl border bg-muted/30 p-4 text-sm text-muted-foreground">
                Waiting for the leader to set a destination.
              </p>
            )}
          </CardContent>
        </Card>

        <aside className="space-y-5" aria-label="Convoy details">
          <Card className="rounded-2xl shadow-sm">
            <CardHeader className="space-y-0 p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-base font-semibold">
                  <Users className="size-5 text-primary" aria-hidden="true" /> Members
                </h2>
                <Badge variant="secondary" className="tabular-nums">{members.length}</Badge>
              </div>
            </CardHeader>
            <CardContent className="px-4 pb-4 sm:px-5 sm:pb-5">
              {members.length ? (
                <ul className="divide-y">
                  {members.map((member) => {
                    const name = member.profiles?.display_name || "Member";
                    const initials = name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
                    return (
                      <li key={member.id} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold" aria-hidden="true">{initials}</span>
                        <div className="min-w-0 flex-1">
                          <p className="break-words text-sm font-semibold">
                            {name} {member.user_id === user?.id && <span className="font-normal text-muted-foreground">(you)</span>}
                          </p>
                          <p className="mt-0.5 flex items-center gap-1 text-xs capitalize text-muted-foreground">
                            {roleIcon(member.role)} {member.role}
                          </p>
                          <span className={`mt-2 inline-flex rounded-full px-2 py-0.5 text-xs capitalize ${statusColor(member.status)}`}>
                            {member.status.replace("_", " ")}
                          </span>
                        </div>
                        {isLeader && member.user_id !== user?.id && (
                          <Button variant="ghost" size="icon" className="size-8 text-destructive hover:bg-destructive/10 hover:text-destructive"
                            aria-label={`Remove ${name}`} title="Remove member"
                            onClick={() => handleRemoveMember(member.id, member.user_id)}>
                            <UserMinus className="size-4" />
                          </Button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              ) : <p className="text-sm text-muted-foreground">No members to display yet.</p>}
            </CardContent>
          </Card>

          <Card className="rounded-2xl shadow-sm">
            <CardHeader className="space-y-0 p-4 sm:p-5">
              <h2 className="flex items-center gap-2 text-base font-semibold">
                <Route className="size-5 text-primary" aria-hidden="true" /> Trip controls
              </h2>
            </CardHeader>
            <CardContent className="space-y-2 px-4 pb-4 sm:px-5 sm:pb-5">
              {(!convoy.destination_address || !hasDestinationCoordinates) && (
                <Button variant="outline" className="w-full justify-start" onClick={() => navigate(`/convoy/${id}/map`)}>
                  <Navigation className="size-4" /> Open convoy map
                </Button>
              )}
              <Button variant="outline" className="w-full justify-start" onClick={() => navigate(`/convoy/${id}/alerts`)}>
                <Bell className="size-4" /> Alerts
              </Button>
              {isLeader && convoy.status === "forming" && (
                <Button onClick={handleStartConvoy} disabled={startingConvoy} className="w-full justify-start">
                  <Play className="size-4" /> {startingConvoy ? "Starting…" : "Start convoy"}
                </Button>
              )}
              {isLeader && convoy.status === "active" && (
                <>
                  <Dialog open={regroupOpen} onOpenChange={setRegroupOpen}>
                    <DialogTrigger asChild>
                      <Button variant="outline" className="w-full justify-start text-destructive hover:bg-destructive/10 hover:text-destructive">
                        <Radio className="size-4" /> Call regroup
                      </Button>
                    </DialogTrigger>
                    <DialogContent>
                      <DialogHeader>
                        <DialogTitle className="flex items-center gap-2">
                          <AlertTriangle className="size-5 text-destructive" /> Call regroup
                        </DialogTitle>
                        <DialogDescription>Notify convoy members to pull over safely.</DialogDescription>
                      </DialogHeader>
                      <div className="space-y-4">
                        <div className="space-y-2">
                          <Label htmlFor="regroup-message">Message (optional)</Label>
                          <Input id="regroup-message" placeholder="Pull over at the next rest stop"
                            value={regroupMessage} onChange={(event) => setRegroupMessage(event.target.value)} />
                        </div>
                        <Button onClick={handleCallRegroup} variant="destructive" className="w-full">
                          <Radio className="size-4" /> Send regroup alert
                        </Button>
                      </div>
                    </DialogContent>
                  </Dialog>
                  <Button variant="secondary" className="w-full justify-start" onClick={handleEndConvoy}>
                    <Square className="size-4" /> End trip
                  </Button>
                </>
              )}
              {!isLeader && (
                <Button variant="ghost" className="w-full justify-start text-destructive hover:bg-destructive/10 hover:text-destructive"
                  onClick={handleLeaveConvoy}>
                  <UserMinus className="size-4" /> Leave convoy
                </Button>
              )}
            </CardContent>
          </Card>
        </aside>
      </main>
    </div>
  );
}
