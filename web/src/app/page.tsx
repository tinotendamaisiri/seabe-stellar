import { Reach } from "@/components/Reach";
import { Start } from "@/components/Start";

const PEOPLE = ["Petrol attendants", "Waiters", "Barbers", "Market vendors", "Drivers", "Cleaners"];

export default function Home() {
  return (
    <div className="home">
      <Reach />
      <section className="hero">
        <h1>
          <span className="line">One tip can’t buy a share.</span> <span className="soft">A whole street</span> can.
        </h1>
        <div className="bottom">
          <div>
            <small>For people who live on tips</small>
            <p className="say">
              Your agent meets the agents of others when the day ends. They pick one share and buy
              it together.
            </p>
          </div>
          <div className="chips">
            <a className="chip dark" href="#try">Fill a street</a>
            <a className="chip" href="#how">How it works</a>
          </div>
        </div>
      </section>

      <section className="how" id="how">
        <div>
          <h2>An agent that works only for you</h2>
          <p className="lead">
            It knows what you need the money for, what you fear and what you refuse. It brainstorms
            with the other agents on your behalf.
          </p>
        </div>
        <div className="right">
          <small>01 / While you work</small>
          <h3>Tipped. Paid. Yours.</h3>
          <p>
            Clients scan your code or use the card machine. The money lands in your own account,
            and no agent is involved.
          </p>
        </div>
        <div className="low">
          <small>Who holds the money</small>
          <p>
            Nobody but you. You sign how much your agent may spend in a day, and a contract on
            Stellar keeps it to that. An agent can always keep your money out.
          </p>
        </div>
        <div className="right low">
          <small>02 / When the day ends</small>
          <h3>Meet. Brainstorm. Buy.</h3>
          <p>
            The agents research companies, compare ideas and vote. You own exactly the part your tips
            bought, and you can sell it alone.
          </p>
        </div>
        <ul className="people">
          {PEOPLE.map((who) => (
            <li key={who}>{who}</li>
          ))}
        </ul>
      </section>

      <section className="try" id="try">
        <Start />
      </section>
    </div>
  );
}
