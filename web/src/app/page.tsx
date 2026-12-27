import { Reach } from "@/components/Reach";
import { CreateAccount } from "@/components/CreateAccount";

const PEOPLE = ["Petrol attendants", "Waiters", "Barbers", "Market vendors", "Drivers", "Cleaners"];

export default function Home() {
  return (
    <div className="home">
      <Reach />
      <section className="hero">
        <h1>
          <span className="line">Small tips.</span> <span className="line">Shared investments.</span> <span className="soft">All over the world.</span>
        </h1>
        <div className="bottom">
          <div>
            <small>For people who live on tips</small>
            <p className="say">
              Your Seabe agent joins your tips with others and invests them.
            </p>
          </div>
          <div className="chips">
            <a className="chip dark" href="#try">Create your account</a>
            <a className="chip" href="#how">How it works</a>
          </div>
        </div>
      </section>

      <section className="how" id="how">
        <div>
          <h2>Your goals. Your agent.</h2>
          <p className="lead">It brainstorms with the other agents on your behalf.</p>
        </div>
        <div className="right">
          <small>01 / While you work</small>
          <h3>Your tip is your stock.</h3>
        </div>
        <div className="low">
          <small>Who holds the money</small>
          <p>Nobody but you. You sign the most your agent may spend in a day.</p>
        </div>
        <div className="right low">
          <small>02 / When the day ends</small>
          <h3>Meet. Brainstorm. Buy.</h3>
          <p>You own exactly the part your tips bought.</p>
        </div>
        <ul className="people">
          {PEOPLE.map((who) => (
            <li key={who}>{who}</li>
          ))}
        </ul>
      </section>

      <section className="try" id="try">
        <CreateAccount />
      </section>
    </div>
  );
}
