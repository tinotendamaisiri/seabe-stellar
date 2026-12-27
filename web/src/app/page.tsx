import { Reach } from "@/components/Reach";
import { CreateAccount } from "@/components/CreateAccount";
import { JOBS } from "@/components/jobs";
import { LogIn } from "@/components/LogIn";
import { TO_MY_PAGE } from "@/lib/mine";

export default function Home() {
  return (
    <div className="home">
      <script dangerouslySetInnerHTML={{ __html: TO_MY_PAGE }} />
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
            <LogIn className="chip" />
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
          {JOBS.map((who) => (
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
