import { OBJECT_STATUS_KEYS, type Home, type ObjectStatus, type ProgramCounts } from "@gps_crm/shared";
import { useQuery } from "@tanstack/react-query";
import { Button, Skeleton } from "antd";
import { useState } from "react";
import { Link } from "react-router";
import { useCan } from "../../lib/session";
import { LoadError, NoAccess, PageHeader, Panel } from "../../ui";
import { ObjectCreateDrawer } from "../objects/ObjectCreateDrawer";
import { GlobalSearch } from "../search/GlobalSearch";
import { SubscriberCreateDrawer } from "../subscribers/SubscriberCreateDrawer";
import { countText, fetchHome, HOME_KEY } from "./home.api";

function Counters({ counts }: { counts: Home["counts"] }) {
  const items = [
    { label: "Клієнти", to: "/subscribers", count: counts.clients },
    { label: "Активні об'єкти", to: "/objects?status=active", count: counts.activeObjects },
    { label: "Спливають договори", to: "/contracts?expiring=true", count: counts.expiringContracts },
  ];
  return (
    <div className="home-counters">
      {items.map(
        ({ label, to, count }) =>
          count && (
            <Link key={to} to={to} className="home-counter">
              <span className="list-meta">{label}</span>
              <span className="home-counter-value">{countText(count)}</span>
              <span className="home-counter-link">Відкрити список</span>
            </Link>
          ),
      )}
    </div>
  );
}

// D93, Г1-Г3: each number opens the list it counts; a record, so a new status needs its tile
const OBJECT_TILE_LABELS: Record<ObjectStatus, string> = {
  active: "Активні об'єкти",
  suspended: "Призупинені об'єкти",
  repair: "Об'єкти на ремонті",
  disconnected: "Відключені об'єкти",
};

function ProgramPanel({ program }: { program: ProgramCounts }) {
  const { id, name, clients, objects } = program;
  const tiles = [
    { label: "Клієнти", to: `/subscribers?programId=${id}`, count: clients },
    ...(objects
      ? OBJECT_STATUS_KEYS.map((status) => ({
          label: OBJECT_TILE_LABELS[status],
          to: `/objects?programId=${id}&status=${status}`,
          count: objects[status],
        }))
      : []),
  ];
  return (
    <Panel title={name}>
      <div className="home-stats">
        {tiles.map(({ label, to, count }) => (
          <Link key={to} to={to} className="home-stat">
            <span className="list-meta">{label}</span>
            <span className="home-stat-value">{countText(count)}</span>
          </Link>
        ))}
      </div>
    </Panel>
  );
}

function QuickActions() {
  const canAddClient = useCan("subscribers.write");
  const canAddObject = useCan("objects.write");
  const [opened, setOpened] = useState<"client" | "object" | null>(null);
  if (!canAddClient && !canAddObject) return null;
  return (
    <div className="home-actions">
      {canAddClient && <Button onClick={() => setOpened("client")}>Новий клієнт</Button>}
      {canAddObject && <Button onClick={() => setOpened("object")}>Новий об'єкт</Button>}
      <SubscriberCreateDrawer open={opened === "client"} onClose={() => setOpened(null)} />
      <ObjectCreateDrawer open={opened === "object"} onClose={() => setOpened(null)} />
    </div>
  );
}

// search-exports.md B: the start page of stage 1 instead of a dashboard (D24)
function HomeScreen() {
  // Fresh on every visit: the page shows what the person changed a moment ago on another one
  const home = useQuery({ queryKey: HOME_KEY, queryFn: ({ signal }) => fetchHome(signal), staleTime: 0 });
  return (
    <>
      <PageHeader title="Головна" />
      <Panel>
        <GlobalSearch isLarge />
        <QuickActions />
      </Panel>
      {home.error && <LoadError error={home.error} onRetry={() => void home.refetch()} />}
      {!home.data && !home.error && <Skeleton active />}
      {home.data && (
        <>
          <Counters counts={home.data.counts} />
          {home.data.programs.length > 0 && (
            <div className="home-programs">
              {home.data.programs.map((program) => (
                <ProgramPanel key={program.id} program={program} />
              ))}
            </div>
          )}
        </>
      )}
    </>
  );
}

export function HomePage() {
  const canRead = useCan("subscribers.read");
  return canRead ? <HomeScreen /> : <NoAccess />;
}
