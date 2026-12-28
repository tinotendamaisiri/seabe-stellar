import type { Keypair } from "@stellar/stellar-sdk";
import type { ChainId } from "../src/lib/chains";
import { derived } from "../src/lib/secrets";
import type { Person, Rules } from "../src/lib/types";

/** Where our test workers live, and names people have there. */
const WORLD = `
Harare, Zimbabwe: Tendai Rudo Farai Chipo Tatenda
Lagos, Nigeria: Chidi Amaka Tunde Ngozi Emeka
Nairobi, Kenya: Wanjiru Otieno Achieng Kamau Njeri
Accra, Ghana: Kofi Ama Kwame Abena Yaw
Johannesburg, South Africa: Thabo Lerato Sipho Naledi Pieter
Cairo, Egypt: Omar Mona Youssef Salma Karim
Casablanca, Morocco: Hamza Imane Mehdi Zineb Rachid
Addis Ababa, Ethiopia: Abebe Selam Dawit Hana Yonas
Kampala, Uganda: Okello Nakato Mugisha Achen Ssali
Dakar, Senegal: Moussa Fatou Ibrahima Awa Cheikh
New York, United States: Maria James Aaliyah Chris Dana
Boston, United States: Liam Grace Marcus Nora Devin
San Francisco, United States: Kai Elena Jordan Mei Theo
Toronto, Canada: Olivia Noah Priya Ethan Chloe
Mexico City, Mexico: Lupita Diego Ximena Jorge Paola
Sao Paulo, Brazil: Joao Camila Rafael Bruna Tiago
Buenos Aires, Argentina: Martina Santiago Lucia Mateo Julieta
Bogota, Colombia: Andres Valentina Camilo Daniela Felipe
Lima, Peru: Rosa Luis Milagros Hugo Carmen
Santiago, Chile: Ignacio Catalina Benjamin Javiera Cristobal
Kingston, Jamaica: Andre Shanice Omar Keisha Delroy
London, United Kingdom: Oliver Amelia Harry Isla George
Dublin, Ireland: Conor Aoife Sean Niamh Cian
Paris, France: Lucas Manon Hugo Camille Jules
Berlin, Germany: Lukas Hannah Felix Lena Jonas
Madrid, Spain: Alejandro Laura Pablo Marta Sergio
Lisbon, Portugal: Ines Duarte Beatriz Goncalo Marta
Rome, Italy: Giulia Marco Chiara Luca Sofia
Amsterdam, Netherlands: Daan Sanne Bram Lotte Thijs
Stockholm, Sweden: Erik Astrid Oskar Elsa Nils
Warsaw, Poland: Kasia Piotr Ania Tomek Magda
Athens, Greece: Nikos Eleni Giorgos Katerina Dimitris
Istanbul, Turkey: Emre Elif Mert Zeynep Can
Bucharest, Romania: Andrei Ioana Mihai Elena Radu
Tbilisi, Georgia: Giorgi Nino Luka Mariam Davit
Dubai, United Arab Emirates: Ahmed Layla Hassan Noura Saeed
Amman, Jordan: Khaled Rania Tariq Dina Zaid
Mumbai, India: Rahul Anjali Vikram Pooja Arjun
Karachi, Pakistan: Bilal Ayesha Usman Sana Hamid
Dhaka, Bangladesh: Rahim Nusrat Tanvir Farzana Imran
Colombo, Sri Lanka: Nuwan Dilini Kasun Sanduni Ruwan
Kathmandu, Nepal: Bikash Sita Prakash Asmita Suman
Bangkok, Thailand: Somchai Malee Anan Nok Krit
Hanoi, Vietnam: Linh Minh Huong Tuan Mai
Manila, Philippines: Jose Maricel Paolo Liza Ramon
Jakarta, Indonesia: Budi Siti Agus Dewi Rizky
Kuala Lumpur, Malaysia: Aiman Nurul Wei Farah Hafiz
Seoul, South Korea: Minjun Seoyeon Jiho Hayoon Dohyun
Tokyo, Japan: Haruto Yui Ren Sakura Sota
Sydney, Australia: Jack Matilda Lachlan Ruby Cooper
`
  .trim()
  .split("\n")
  .map((line) => {
    const [where, names] = line.split(": ");
    return { where, names: names.split(" ") };
  });

const JOBS = [
  "Waiter", "Barista", "Taxi driver", "Hotel housekeeper", "Hairdresser", "Bartender", "Tour guide",
  "Delivery rider", "Fuel attendant", "Street musician", "Porter", "Barber", "Nail artist", "Car washer",
];
const GOALS = [
  "Saving for college in about ten years. Ups and downs on the way are fine, and I refuse nothing.",
  "A small amount every month for later, at least fifteen years away. I can sit through bad years.",
  "School fees for my kids, eight years from now. I like big companies everyone knows and can wait out a fall.",
  "I want to own a part of the companies I use. No date in mind, and a fall in price doesn't scare me.",
  "Saving for my own shop in six or seven years. Some risk is fine if the company is solid.",
  "A cushion for much later. I like companies that pay a dividend, and I can bear a fall of a third.",
  "Something for when I am old, twenty years or more. I won't touch it before, whatever the price does.",
  "I like technology and can wait many years. Big swings are fine with me.",
];
const NAMED = ["Nike", "Coca-Cola", "Apple", "McDonald's", "Walmart", "Alphabet", "Starbucks", "Disney"];
const BUY: Rules["buy"][] = ["agent", "named", "known", "agent", "funds", "named", "agent", "known"];
const DAILY = [1, 2, 5, 10, 3];
const NEVER = [[], ["Tobacco"], [], ["Weapons"], ["Alcohol", "Gambling"], []];

/** The first group's investment asks for at least this much from everyone, which is more than one of them allows. */
export const LIMITED_GROUP = { size: 16, least: 0.75 };
export const LIMITED = 5;
const LOW_LIMIT = 0.5;

/** People whose dollars come over LayerZero or Axelar, by the number of their account. */
const LANES: { first: number; id: ChainId }[] = [
  { first: 600, id: "layerzero" },
  { first: 700, id: "axelar" },
];

/** Always the same people, so that a run that broke off can go on. */
export const keyOf = (n: number): Keypair => derived("many", String(n));

export type TestPerson = Omit<Person, "dailyMax" | "keep"> & {
  clockOut: string;
  zone: string;
  rules: Rules;
  from: ChainId;
  dollars: number;
};

const pick = <T>(list: T[], n: number): T => list[n % list.length];

/** What the server needs to open the account, and what we send to it on another chain. */
export function personAt(n: number): TestPerson {
  // Neighbours in the list come from different countries, so that every group is mixed.
  const { where, names } = pick(WORLD, n * 7);
  const lane = LANES.find(({ first }) => n >= first && n < first + 100)?.id;
  const isFirstGroup = n < LIMITED_GROUP.size;
  const buy = pick(BUY, n);
  const rules: Rules = {
    invest: "all",
    above: 0,
    dailyMax: n === LIMITED ? LOW_LIMIT : pick(DAILY, n),
    buy,
    companies: buy === "named" ? pick(NAMED, Math.floor(n / 3)) : "",
    never: pick(NEVER, n),
    neverCompanies: "",
  };
  return {
    name: `${pick(names, Math.floor(n / WORLD.length))} ${String.fromCharCode(65 + ((n * 11) % 26))}.`,
    work: pick(JOBS, n * 5 + Math.floor(n / WORLD.length)),
    ...{ where, goals: pick(GOALS, n * 3), reach: "world", rules },
    ...{ clockOut: `${17 + (n % 6)}:00`, zone: "UTC" },
    from: lane ?? (isFirstGroup ? (n % 2 ? "sepolia" : "arc") : n % 3 ? "sepolia" : "arc"),
    dollars: n === LIMITED ? 1 : isFirstGroup ? LIMITED_GROUP.least : n < 500 ? (n % 3 ? 0.04 : 0.05) : lane ? 0.1 : 0.3,
  };
}
