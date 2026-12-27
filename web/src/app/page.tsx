import { Start } from "@/components/Start";
import { Table } from "@/components/Table";

const EXAMPLE = [
  { who: "1", name: "Pump 4" },
  { who: "2", name: "Table 9" },
  { who: "3", name: "Fruit stall" },
  { who: "4", name: "Car wash" },
  { who: "5", name: "Counter" },
];

export default function Home() {
  return (
    <div className="home">
      <section>
        <h1>One tip can’t buy a share. A whole street of tips can.</h1>
        <p className="lead">
          Clients tip you as they always do, and the money is yours right away. When the day ends,
          your agent sits down with the agents of others who live on tips. They argue about which
          share to buy, and put the small tips together. You own exactly what your tips bought.
        </p>
        <Start />
      </section>
      <Table seats={EXAMPLE} middle={["$9", "in small tips"]} fill={0.8} />
    </div>
  );
}
