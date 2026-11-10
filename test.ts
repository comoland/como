import { run } from 'como:sandbox';

setInterval(() => {
  console.log("interval");
}, 100);

const retults =  await run(`
const r = {|
  console.log("Hello, world");
  const p = await call("Hello, world");
  // throw new Error("Hello, world");
  return p;
`,async (msg: string) => {
  console.log("msg from sandbox => ", msg);
  await new Promise(resolve => setTimeout(resolve, 1000));
  return msg;
})

console.log(retults);


// while (true) {
//   await new Promise(resolve => setTimeout(resolve, 10));

//   const forks = [
//     run(`
//       console.log("Hello, world");
//     `),
//     run(`
//       console.log("Hello, world");
//     `),
//     run(`
//       console.log("Hello, world");
//     `),
//   ]

//   const results = await Promise.all(forks);
//   console.log(results);
//   if (results.length !== forks.length) {
//     throw new Error("Failed to run");
//   }

//   const filteredResults = results.filter(result => result.stdout === "Hello, world");
//   if (filteredResults.length !== forks.length) {
//     throw new Error("Failed to run");
//   }

//   console.log("done");
//   Como.GC()
// }

// setInterval(() => {
//   console.log("interval");
// }, 100);


// (async function(){

// })();





// // // await(async function(){
// //   try {
// //     const __call =  async (msg) => {
// //       return "ddddddddddddddasdasdasdadasdasdadas asdad";
// //     };
// //     console.log("dddddddddddddddddddddd");
// //     const result = await __call("Hello, world");
// //     console.log("result");
// //     console.log(result);
// //   } catch (error) {
// //     console.log(error.message);
// //   }
// //   // })();

// //   console.log("done");
// //   process.exit(0);


// await Promise.resolve();

// const ret = await run(`

//   try {
//     const __call =  async (msg) => {
//       return "ddddddddddddddasdasdasdadasdasdadas asdad";
//     };
//     console.log("dddddddddddddddddddddd");

//     const result = await call("Hello, world");
//     console.log("message from parent ==> ");
//     await Promise.resolve();
//     console.log(result);
//   } catch (error) {
//     console.log(error.message);
//   }

// `, async (msg: string) => {
//   console.log("msg from sandbox => ", msg);
//   await new Promise(resolve => setTimeout(resolve, 1000));
//   return msg;
// });



// console.log(ret);