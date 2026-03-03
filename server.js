const express = require("express");
require("dotenv").config();

const identifyRoutes = require("./routes/identifyRoutes");

const app = express();
app.use(express.json());

app.use("/identify", identifyRoutes);

app.listen(process.env.PORT, () => {
  console.log(`Server running on port ${process.env.PORT}`);
});